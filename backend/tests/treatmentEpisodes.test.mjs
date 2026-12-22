import assert from "node:assert/strict";
import test from "node:test";
import { storedProviderSummariesSchema } from "@azime/contracts";
import { testRecordFixtures } from "../dist/records/testRecordFixtures.js";
import { buildTreatmentEpisodes } from "../dist/queries/treatmentEpisodes.js";
import {
  buildCompressedCaseSummaryInput,
  sanitizeKeyRecordIds,
} from "../dist/ai/conservativeCareRollup.js";
import { buildSynthesisUserPrompt } from "../dist/ai/clinicalSummaryPrompt.js";

const ptFixture = testRecordFixtures.find((f) => f.documentType === "therapy_note");
const encounterFixture = testRecordFixtures.find((f) => f.documentType === "encounter");

const ptNote = (recordId, providerId, regions, eventDate = ptFixture.eventDate) => ({
  recordId,
  documentType: "therapy_note",
  eventDate,
  documentMetadata: {},
  provider: {
    id: providerId,
    name: providerId,
    kind: "facility",
    discipline: "Physical Therapy",
  },
  extraction: { ...ptFixture.summary, regions },
});

const chiroVisit = (recordId, providerId, eventDate, regions = ["lumbar_spine"]) => ({
  recordId,
  documentType: "encounter",
  eventDate,
  documentMetadata: {},
  provider: {
    id: providerId,
    name: "Apex Chiropractic",
    kind: "facility",
    discipline: "Chiropractic",
  },
  extraction: { ...encounterFixture.summary, regions },
});

const orthoVisit = (recordId, eventDate) => ({
  recordId,
  documentType: "encounter",
  eventDate,
  documentMetadata: {},
  provider: {
    id: "ortho-1",
    name: "Dr. Spine",
    kind: "individual",
    discipline: "Orthopedics",
  },
  extraction: { ...encounterFixture.summary, regions: ["lumbar_spine"] },
});

test("a therapy provider with no notes for the region gets no episode", () => {
  const episodes = buildTreatmentEpisodes(
    [
      ptNote(1, "spine-pt", ["lumbar_spine"]),
      ptNote(2, "spine-pt", ["cervical_spine"]),
      ptNote(3, "knee-pt", ["knee"]),
    ],
    "lumbar_spine",
  );

  assert.equal(episodes.length, 1);
  assert.equal(episodes[0].documentCount, 1);
  assert.equal(episodes[0].courseSummary, undefined);
  assert.deepEqual(episodes[0].records.map((r) => r.recordId), [1]);
});

test("high-volume chiropractic episodes compress to milestones with exact pre/post-injury counts", () => {
  const visits = Array.from({ length: 12 }, (_, index) => {
    const day = String(index + 1).padStart(2, "0");
    // Visits 1..3 before injury (2026-01-01..03), visits 4..12 on/after injury (2026-02-04..12).
    const month = index < 3 ? "01" : "02";
    return chiroVisit(100 + index, "chiro-1", `2026-${month}-${day}`);
  });

  const episodes = buildTreatmentEpisodes(visits, "lumbar_spine", {
    injuries: [{ date: "2026-02-01", type: "specific", description: "MVC" }],
    providerSummaries: [
      {
        providerId: "chiro-1",
        providerName: "Apex Chiropractic",
        dateRange: "2026-01-01 to 2026-02-12",
        providerSummary: "12 chiropractic visits with transient relief.",
        // Includes a hallucinated id (999) and omits earliest (100) and latest (111).
        keyRecordIds: [103, 107, 999],
      },
    ],
  });

  assert.equal(episodes.length, 1);
  const [episode] = episodes;
  assert.equal(episode.documentCount, 12);
  assert.deepEqual(
    episode.records.map((r) => r.recordId),
    [100, 103, 107, 111],
  );
  assert.deepEqual(episode.courseSummary, {
    dateRange: { firstDate: "2026-01-01", lastDate: "2026-02-12" },
    preInjuryVisitCount: 3,
    postInjuryVisitCount: 9,
    undatedVisitCount: 0,
    omittedRoutineRecordCount: 8,
    providerSummary: "12 chiropractic visits with transient relief.",
  });
});

test("Pass 2A input compresses high-volume conservative care while keeping physician records verbatim", () => {
  const chiroVisits = Array.from({ length: 15 }, (_, index) =>
    chiroVisit(
      10 + index,
      "chiro-1",
      `2026-03-${String(index + 1).padStart(2, "0")}`,
    ),
  );
  const orthoVisits = [
    orthoVisit(1, "2026-03-02"),
    orthoVisit(2, "2026-03-14"),
  ];
  const smallPtVisits = [
    ptNote(50, "small-pt", ["lumbar_spine"], "2026-03-05"),
    ptNote(51, "small-pt", ["lumbar_spine"], "2026-03-08"),
  ];
  const allArtifacts = [...orthoVisits, ...smallPtVisits, ...chiroVisits].sort(
    (a, b) => (a.eventDate ?? "").localeCompare(b.eventDate ?? "") || a.recordId - b.recordId,
  );

  const { records, conservativeCareRollups } = buildCompressedCaseSummaryInput(
    allArtifacts,
    [
      {
        providerId: "chiro-1",
        providerName: "Apex Chiropractic",
        dateRange: "2026-03-01 to 2026-03-15",
        providerSummary: "15 routine adjustments; plateaued.",
        keyRecordIds: [14, 19],
      },
    ],
    [{ date: "2026-03-01", type: "specific", description: "Lifting injury" }],
  );

  assert.equal(conservativeCareRollups.length, 1);
  assert.equal(conservativeCareRollups[0].totalRecords, 15);
  assert.deepEqual(
    conservativeCareRollups[0].includedMilestoneRecordIds,
    [10, 14, 19, 24],
  );
  assert.equal(conservativeCareRollups[0].omittedRoutineRecordCount, 11);

  // All 2 ortho visits + 2 small PT visits + 4 chiro milestones = 8 records total (instead of 19).
  assert.equal(records.length, 8);
  assert.ok(records.some((r) => r.recordId === 1));
  assert.ok(records.some((r) => r.recordId === 2));
  assert.ok(records.some((r) => r.recordId === 50));
  assert.ok(records.some((r) => r.recordId === 51));

  const promptWithRollups = buildSynthesisUserPrompt(
    records,
    { regions: ["lumbar_spine"], injuries: [] },
    conservativeCareRollups,
  );
  assert.ok(promptWithRollups.includes("Conservative care course rollups"));
  assert.ok(promptWithRollups.includes("15 routine adjustments; plateaued."));

  const promptWithoutRollups = buildSynthesisUserPrompt(
    orthoVisits,
    { regions: ["lumbar_spine"], injuries: [] },
    [],
  );
  assert.ok(!promptWithoutRollups.includes("Conservative care course rollups"));
});

test("stored provider summaries parse legacy rows without keyRecordIds or providerId", () => {
  const parsed = storedProviderSummariesSchema.parse({
    schemaVersion: "v1",
    providerSummaries: [
      {
        providerName: "Legacy Clinic",
        dateRange: "2026-01-01 to 2026-02-01",
        providerSummary: "Summary text.",
      },
    ],
  });
  assert.deepEqual(parsed.providerSummaries[0].keyRecordIds, []);
  assert.equal(parsed.providerSummaries[0].providerId, undefined);
  assert.deepEqual(
    sanitizeKeyRecordIds([{ recordId: 5 }, { recordId: 9 }], [9, 999, 5, 5]),
    [5, 9],
  );
});
