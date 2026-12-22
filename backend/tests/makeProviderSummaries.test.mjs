import assert from "node:assert/strict";
import test from "node:test";
import { testRecordFixtures } from "../dist/records/testRecordFixtures.js";
import {
  ProviderSummaryBatchError,
  computeProviderSummarySourceHash,
  groupDocumentExtractionArtifactsByProvider,
  makeProviderSummaries,
} from "../dist/ai/makeProviderSummaries.js";
import {
  extractUpstreamStatus,
  formatAggregateSummaryError,
} from "../dist/controllers/caseAggregateSummaryController.js";

const encounterFixture = testRecordFixtures.find(
  (fixture) => fixture.documentType === "encounter",
);

const artifact = (recordId, provider, eventDate, overrides = {}) => ({
  recordId,
  documentType: "encounter",
  eventDate,
  documentMetadata: {},
  provider,
  extraction: { ...encounterFixture.summary, ...overrides },
});

const chiroProvider = {
  id: "prov-chiro",
  name: "Apex Chiropractic",
  kind: "facility",
  discipline: "Chiropractic",
};

const orthoProvider = {
  id: "prov-ortho",
  name: "Dr. Ortho",
  kind: "individual",
  discipline: "Orthopedics",
};

const painProvider = {
  id: "prov-pain",
  name: "Summit Pain",
  kind: "facility",
  discipline: "Pain Management",
};

test("computeProviderSummarySourceHash is order-independent for object keys and invalidates on content changes", () => {
  const [groupA] = groupDocumentExtractionArtifactsByProvider([
    artifact(1, chiroProvider, "2025-01-10", {
      chiefComplaint: "Low back pain",
      assessment: "Lumbar strain",
    }),
  ]);
  const [groupASameDifferentKeyOrder] =
    groupDocumentExtractionArtifactsByProvider([
      {
        ...groupA.records[0],
        extraction: {
          assessment: "Lumbar strain",
          chiefComplaint: "Low back pain",
          ...Object.fromEntries(
            Object.entries(encounterFixture.summary).filter(
              ([key]) => key !== "chiefComplaint" && key !== "assessment",
            ),
          ),
        },
      },
    ]);
  const [groupChanged] = groupDocumentExtractionArtifactsByProvider([
    artifact(1, chiroProvider, "2025-01-10", {
      chiefComplaint: "Updated low back pain",
      assessment: "Lumbar strain",
    }),
  ]);

  assert.equal(
    computeProviderSummarySourceHash(groupA),
    computeProviderSummarySourceHash(groupASameDifferentKeyOrder),
  );
  assert.notEqual(
    computeProviderSummarySourceHash(groupA),
    computeProviderSummarySourceHash(groupChanged),
  );
});

test("makeProviderSummaries checkpoints completed providers on partial batch failure and reuses them on retry", async () => {
  const artifacts = [
    artifact(1, chiroProvider, "2025-01-01"),
    artifact(2, orthoProvider, "2025-01-05"),
    artifact(3, painProvider, "2025-01-10"),
  ];

  const checkpoints = [];
  const firstRunCalled = [];
  let caughtError = null;

  try {
    await makeProviderSummaries(artifacts, {
      concurrency: 2,
      onProgress: async (partial) => {
        checkpoints.push(partial);
      },
      summarizeProvider: async (group) => {
        firstRunCalled.push(group.providerId);
        if (group.providerId === orthoProvider.id) {
          throw Object.assign(new Error("429 Too Many Requests"), {
            status: 429,
          });
        }
        return {
          providerId: group.providerId,
          providerName: group.providerName,
          dateRange: "2025-01-01",
          providerSummary: `Summary for ${group.providerName}`,
          keyRecordIds: [],
        };
      },
    });
  } catch (error) {
    caughtError = error;
  }

  assert.ok(caughtError instanceof ProviderSummaryBatchError);
  assert.equal(caughtError.providerId, orthoProvider.id);
  assert.equal(caughtError.providerName, "Dr. Ortho");
  assert.equal(caughtError.recordCount, 1);
  assert.equal(caughtError.completedCount, 1);
  assert.equal(caughtError.totalCount, 3);

  // Batch 1 ran Apex Chiropractic + Dr. Ortho concurrently; Apex succeeded and
  // was checkpointed before Dr. Ortho's 429 propagated.
  assert.deepEqual(firstRunCalled, [chiroProvider.id, orthoProvider.id]);
  assert.equal(checkpoints.length, 1);
  assert.deepEqual(
    checkpoints[0].providerSummaries.map((item) => item.providerId),
    [chiroProvider.id],
  );
  assert.ok(checkpoints[0].providerSummaries[0].sourceHash);

  // Retry passes the checkpointed provider summaries back in. Apex Chiropractic
  // should be skipped completely, and only Dr. Ortho + Summit Pain should run.
  const retryCalled = [];
  const retryCheckpoints = [];
  const finalResult = await makeProviderSummaries(artifacts, {
    concurrency: 2,
    existingSummaries: checkpoints[0].providerSummaries,
    onProgress: async (partial) => {
      retryCheckpoints.push(partial);
    },
    summarizeProvider: async (group) => {
      retryCalled.push(group.providerId);
      return {
        providerId: group.providerId,
        providerName: group.providerName,
        dateRange: "2025-01-05",
        providerSummary: `Fresh summary for ${group.providerName}`,
        keyRecordIds: [],
      };
    },
  });

  assert.deepEqual(retryCalled, [orthoProvider.id, painProvider.id]);
  assert.equal(retryCheckpoints.length, 1);
  assert.deepEqual(
    finalResult.providerSummaries.map((item) => item.providerId),
    [chiroProvider.id, orthoProvider.id, painProvider.id],
  );
  assert.equal(
    finalResult.providerSummaries[0].providerSummary,
    "Summary for Apex Chiropractic",
  );
});

test("makeProviderSummaries skips all LLM calls when every provider matches cache, and regenerates only changed providers", async () => {
  const initialArtifacts = [
    artifact(1, chiroProvider, "2025-01-01"),
    artifact(2, orthoProvider, "2025-01-05"),
  ];

  const firstRun = await makeProviderSummaries(initialArtifacts, {
    summarizeProvider: async (group) => ({
      providerId: group.providerId,
      providerName: group.providerName,
      dateRange: "2025-01-01",
      providerSummary: `v1 ${group.providerName}`,
      keyRecordIds: [],
    }),
  });

  // Full cache hit (e.g. Pass 2A failed with 429 after Pass 2B finished).
  const fullHitCalls = [];
  const secondRun = await makeProviderSummaries(initialArtifacts, {
    existingSummaries: firstRun.providerSummaries,
    summarizeProvider: async (group) => {
      fullHitCalls.push(group.providerId);
      return {
        providerId: group.providerId,
        providerName: group.providerName,
        dateRange: "2025-01-01",
        providerSummary: `v2 ${group.providerName}`,
        keyRecordIds: [],
      };
    },
  });

  assert.deepEqual(fullHitCalls, []);
  assert.deepEqual(secondRun, firstRun);

  // Add a new Ortho record: only Ortho regenerates, Chiro is still reused.
  const updatedArtifacts = [
    ...initialArtifacts,
    artifact(3, orthoProvider, "2025-02-01"),
  ];
  const partialHitCalls = [];
  const thirdRun = await makeProviderSummaries(updatedArtifacts, {
    existingSummaries: firstRun.providerSummaries,
    summarizeProvider: async (group) => {
      partialHitCalls.push(group.providerId);
      return {
        providerId: group.providerId,
        providerName: group.providerName,
        dateRange: "2025-01-05 to 2025-02-01",
        providerSummary: `v2 ${group.providerName}`,
        keyRecordIds: [],
      };
    },
  });

  assert.deepEqual(partialHitCalls, [orthoProvider.id]);
  assert.equal(
    thirdRun.providerSummaries.find((p) => p.providerId === chiroProvider.id)
      ?.providerSummary,
    "v1 Apex Chiropractic",
  );
  assert.equal(
    thirdRun.providerSummaries.find((p) => p.providerId === orthoProvider.id)
      ?.providerSummary,
    "v2 Dr. Ortho",
  );
});

test("formatAggregateSummaryError reports exact stage, provider, saved count, and 429 status", () => {
  assert.equal(
    extractUpstreamStatus({ status: 429, message: "Too Many Requests" }),
    429,
  );
  assert.equal(
    extractUpstreamStatus(new Error("RESOURCE_EXHAUSTED from Gemini")),
    429,
  );
  assert.equal(extractUpstreamStatus(new Error("Generic error")), null);

  const pass2BError = new ProviderSummaryBatchError({
    providerId: chiroProvider.id,
    providerName: "Apex Chiropractic",
    recordCount: 104,
    completedCount: 3,
    cachedCount: 2,
    totalCount: 5,
    cause: Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 }),
  });
  const formatted2B = formatAggregateSummaryError(pass2BError, {
    stage: "provider_summaries",
    completedProviders: 0,
    totalProviders: 0,
  });
  assert.equal(formatted2B.statusCode, 429);
  assert.match(
    formatted2B.error,
    /Rate limited \(429\) during provider summary for Apex Chiropractic \(104 records\) — 3\/5 providers saved/,
  );
  assert.equal(formatted2B.details.stage, "provider_summaries");
  assert.equal(formatted2B.details.completedProviders, 3);

  const formatted2A = formatAggregateSummaryError(
    Object.assign(new Error("429 Too Many Requests"), { status: 429 }),
    {
      stage: "case_summary",
      completedProviders: 5,
      totalProviders: 5,
    },
  );
  assert.equal(formatted2A.statusCode, 429);
  assert.match(
    formatted2A.error,
    /Rate limited \(429\) during case summary synthesis \(Pass 2A\) — all 5\/5 provider summaries saved/,
  );
  assert.equal(formatted2A.details.stage, "case_summary");
});
