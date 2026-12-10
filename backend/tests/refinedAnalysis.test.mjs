import assert from "node:assert/strict";
import test from "node:test";
import {
  initializePhysicianSteering,
  refinedAnalysisInputSnapshotSchema,
  refinedAnalysisResponseSchema,
} from "@azime/contracts";
import { buildRefinedAnalysisInputSnapshot } from "../dist/ai/refinedAnalysisInputSnapshot.js";
import { buildRefinedAnalysisUserPrompt } from "../dist/ai/refinedAnalysisPrompt.js";

const rowId = "11111111-1111-4111-8111-111111111111";
const gapId = "22222222-2222-4222-8222-222222222222";
const conflictId = "33333333-3333-4333-8333-333333333333";
const addedId = "44444444-4444-4444-8444-444444444444";
const identity = { id: 12, updatedAt: "2026-09-29T12:00:00.000Z" };

function fixture() {
  return {
    caseContext: {
      caseType: "IME",
      injuries: [{ id: "00000000-0000-4000-8000-000000000001", date: "2026-01-01", type: "specific", description: null }],
    },
    scope: { region: "lumbar_spine", diagnoses: ["strain", "disc_herniation"] },
    diagnoses: {
      caseId: 1,
      region: "lumbar_spine",
      diagnoses: ["strain", "disc_herniation"].map((canonicalDx) => ({
        canonicalDx,
        source: "records",
        status: "working",
        reason: null,
      })),
      revision: 3,
      updatedAt: "2026-01-02T00:00:00.000Z",
    },
    caseSummary: {
      id: 7,
      caseId: 1,
      summary: {
        schemaVersion: "v2",
        sourceMetadata: {
          provider: "gemini",
          model: "test",
          sourceRecordCount: 2,
        },
        incidentNarrative: "Documented injury",
        caseWideSummary: "Case summary",
        psychosocialFactors: null,
        statusTimeline: [
          {
            recordId: "21",
            date: "2026-02-01",
            providerName: "Test physician",
            providerType: "Orthopedic Surgery",
            subjective: "Pain 6/10",
            objective: "Strength 5/5",
            functional: "Walking limited",
          },
          {
            recordId: "22",
            date: "2026-03-01",
            providerName: "Test therapist",
            providerType: "Physical Therapy",
            subjective: "Pain 3/10",
            objective: null,
            functional: "Walking 30 minutes",
          },
        ],
      },
    },
    preExam: {
      ...identity,
      ladder: [{ treatmentId: "pt", category: "conservative" }],
      analysis: {
        schemaVersion: "draft-v2",
        sourceMetadata: { provider: "gemini", model: "test" },
        treatmentAnalysis: [
          {
            id: rowId,
            treatmentId: "pt",
            treatment: "Physical therapy",
            source: "taxonomy",
            suggestionReason: null,
            suggestionReasoning: "",
            recordDetail: "Two visits",
            recordStatus: "Completed",
            episodeIds: ["episode-1"],
            assessments: ["strain", "disc_herniation"].map((canonicalDx) => ({
              canonicalDx,
              aiApplicability: "applicable",
              aiApplicabilityRationale: "Relevant",
            })),
            aiExhaustion: "exhausted",
            aiExhaustionRationale: "Original AI exhaustion rationale",
          },
        ],
        evidenceGaps: [
          {
            id: gapId,
            gap: "Duration unclear",
            significance: "Limits exhaustion assessment",
          },
        ],
        inconsistencies: [
          { id: conflictId, description: "Conflicting dates", type: "Record" },
        ],
      },
    },
    steering: {
      id: 9,
      caseId: 1,
      region: "lumbar_spine",
      revision: 2,
      steering: initializePhysicianSteering(identity),
      createdAt: identity.updatedAt,
      updatedAt: identity.updatedAt,
    },
  };
}

test("snapshot includes enriched Pass 2 chronology and only the agreed clinical inputs", () => {
  const args = fixture();
  const snapshot = buildRefinedAnalysisInputSnapshot(args);
  assert.deepEqual(
    Object.keys(snapshot.input).sort(),
    [
      "caseContext",
      "scope",
      "caseSummary",
      "reviewedAnalysis",
    ].sort(),
  );
  assert.deepEqual(
    snapshot.input.caseSummary.statusTimeline,
    args.caseSummary.summary.statusTimeline,
  );
  assert.equal(snapshot.input.caseSummary.caseWideSummary, "Case summary");
  assert.equal(snapshot.input.caseSummary.sourceMetadata, undefined);
  assert.equal(snapshot.basedOn.caseSummaryId, 7);
  assert.equal(snapshot.basedOn.physicianSteeringRevision, 2);
  assert.equal(snapshot.basedOn.diagnosesRevision, 3);
  assert.deepEqual(snapshot.physicianSteering, args.steering.steering);
  assert.equal(snapshot.fullReviewedAnalysis.treatments[0].assessments.length, 2);
  assert.deepEqual(snapshot.input.reviewedAnalysis.treatmentIssues, []);
  const prompt = JSON.parse(buildRefinedAnalysisUserPrompt(snapshot.input));
  assert.equal(prompt.fullReviewedAnalysis, undefined);
  assert.equal(
    refinedAnalysisInputSnapshotSchema.safeParse(snapshot).success,
    true,
  );
});

test("snapshot preserves string IDs generated by 3A across all review projections", () => {
  const args = fixture();
  const row = args.preExam.analysis.treatmentAnalysis[0];
  row.id = "treatment-0";
  row.assessments[0].aiApplicability = "unclear";
  args.preExam.analysis.evidenceGaps[0].id = "gap-0";
  args.preExam.analysis.inconsistencies[0].id = "inconsistent-0";
  args.steering.steering.treatments[row.id] = {
    assessments: {
      disc_herniation: { applicability: { action: "agree", note: "Course reviewed" } },
    },
  };

  const snapshot = buildRefinedAnalysisInputSnapshot(args);
  const review = snapshot.input.reviewedAnalysis;
  assert.equal(review.treatmentIssues[0].id, "treatment-0");
  assert.equal(review.treatmentContext[0].id, "treatment-0");
  assert.equal(review.treatmentNotes[0].id, "treatment-0");
  assert.equal(review.evidenceGaps[0].id, "gap-0");
  assert.equal(review.inconsistencies[0].id, "inconsistent-0");
  assert.equal(snapshot.fullReviewedAnalysis.treatments[0].id, "treatment-0");
});

test("projection uses effective judgments and removes superseded AI fields", () => {
  const args = fixture();
  args.steering.steering.treatments[rowId] = {
    assessments: {
      strain: { applicability: { action: "agree", note: "Confirmed" } },
      disc_herniation: {
        applicability: {
          action: "override",
          value: "not_applicable",
          rationale: "No radicular findings",
        },
      },
    },
    exhaustion: {
      action: "override",
      value: "not_exhausted",
      rationale: "Only two visits",
    },
  };
  const before = structuredClone(args);
  const input = buildRefinedAnalysisInputSnapshot(args).input;
  const [issue] = input.reviewedAnalysis.treatmentIssues;
  const [strain] = issue.assessments;
  assert.equal(issue.assessments.length, 1);
  assert.deepEqual(input.reviewedAnalysis.treatmentContext, []);
  assert.equal(issue.exhaustion.value, "not_exhausted");
  assert.equal(issue.exhaustion.rationale, "Only two visits");
  assert.equal(issue.exhaustion.reviewStatus, "override");
  assert.equal(strain.applicability.reviewStatus, "agree");
  assert.equal(strain.applicability.note, "Confirmed");
  assert.equal(issue.aiExhaustion, undefined);
  assert.equal(strain.aiApplicability, undefined);
  assert.deepEqual(args, before);
});

test("pruned treatments and dismissed findings are absent; untouched findings remain", () => {
  const args = fixture();
  args.steering.steering.treatments[rowId] = { disposition: "prune" };
  args.steering.steering.evidenceGaps[gapId] = {
    disposition: "dismiss",
    reason: "Resolved",
  };
  let reviewed = buildRefinedAnalysisInputSnapshot(args).input.reviewedAnalysis;
  assert.deepEqual(reviewed.treatmentIssues, []);
  assert.deepEqual(reviewed.treatmentContext, []);
  assert.deepEqual(reviewed.treatmentNotes, []);
  assert.deepEqual(reviewed.evidenceGaps, []);
  assert.equal(reviewed.inconsistencies[0].reviewed, false);
  args.steering.steering.inconsistencies[conflictId] = {
    disposition: "dismiss",
  };
  reviewed = buildRefinedAnalysisInputSnapshot(args).input.reviewedAnalysis;
  assert.deepEqual(reviewed.inconsistencies, []);
});

test("physician additions join active treatments without fabricating record history", () => {
  const args = fixture();
  args.steering.steering.addedTreatments = [
    {
      id: addedId,
      treatmentId: null,
      treatment: "Physician-added option",
      category: "conservative",
      assessments: {
        strain: {
          applicability: "applicable",
          rationale: "Physician rationale",
        },
      },
      exhaustion: "not_exhausted",
      exhaustionRationale: "Never tried",
    },
  ];
  args.steering.steering.notes = "Focus on function";
  const reviewed =
    buildRefinedAnalysisInputSnapshot(args).input.reviewedAnalysis;
  assert.equal(reviewed.treatmentIssues.length, 1);
  assert.equal(reviewed.treatmentContext.length, 2);
  assert.equal(reviewed.treatmentIssues[0].source, "physician");
  assert.equal(reviewed.treatmentIssues[0].recordStatus, null);
  assert.equal(
    reviewed.treatmentIssues[0].exhaustion.reviewStatus,
    "provided",
  );
  assert.equal(reviewed.physicianNotes, "Focus on function");
});

test("snapshot rejects unsaved, different-region, and obsolete steering", () => {
  for (const change of [
    (args) => {
      args.steering.id = null;
      args.steering.revision = 0;
    },
    (args) => {
      args.steering.region = "cervical_spine";
    },
    (args) => {
      args.preExam.updatedAt = "2026-09-29T13:00:00.000Z";
    },
    (args) => {
      args.steering.steering.preExamAnalysisId = 99;
    },
  ]) {
    const args = fixture();
    change(args);
    assert.throws(() => buildRefinedAnalysisInputSnapshot(args), {
      name: "MissingPrerequisiteError",
    });
  }
});

test("snapshots are independent copies and prompt excludes persistence provenance", () => {
  const args = fixture();
  const snapshot = buildRefinedAnalysisInputSnapshot(args);
  args.caseSummary.summary.statusTimeline[0].subjective = "Later edit";
  args.scope.diagnoses.push("later_diagnosis");
  assert.equal(
    snapshot.input.caseSummary.statusTimeline[0].subjective,
    "Pain 6/10",
  );
  assert.deepEqual(snapshot.input.scope.diagnoses, [
    "strain",
    "disc_herniation",
  ]);
  const prompt = JSON.parse(
    buildRefinedAnalysisUserPrompt({
      ...snapshot.input,
      basedOn: snapshot.basedOn,
    }),
  );
  assert.equal(prompt.basedOn, undefined);
  assert.equal(prompt.evidence, undefined);
  assert.equal(prompt.physicianSteering, undefined);
  assert.deepEqual(
    prompt.caseSummary.statusTimeline,
    snapshot.input.caseSummary.statusTimeline,
  );
  assert.equal(
    refinedAnalysisResponseSchema.safeParse({
      id: 1,
      caseId: 1,
      region: "lumbar_spine",
      inputSnapshot: snapshot,
      analysis: null,
      createdAt: identity.updatedAt,
      updatedAt: identity.updatedAt,
    }).success,
    false,
  );
});

test("classification covers applicability/exhaustion combinations for original and physician-added treatments", () => {
  const cases = [
    ["applicable", "exhausted", "context"],
    ["applicable", "not_exhausted", "issue"],
    ["applicable", "unclear", "issue"],
    ["unclear", "exhausted", "issue"],
    ["unclear", "not_exhausted", "issue"],
    ["unclear", "unclear", "issue"],
    ["not_applicable", "exhausted", "omit"],
    ["not_applicable", "not_exhausted", "omit"],
    ["not_applicable", "unclear", "omit"],
    ["contraIndicated", "exhausted", "omit"],
    ["contraIndicated", "not_exhausted", "omit"],
    ["contraIndicated", "unclear", "omit"],
  ];
  for (const source of ["original", "physician"]) {
    for (const [applicability, exhaustion, expected] of cases) {
      const args = fixture();
      if (source === "original") {
        // Classify physician overrides, not the original AI judgments.
        args.preExam.analysis.treatmentAnalysis[0].assessments.splice(1);
        args.steering.steering.treatments[rowId] = {
          assessments: {
            strain: {
              applicability: {
                action: "override",
                value: applicability,
                rationale: "Effective applicability",
              },
            },
          },
          exhaustion: {
            action: "override",
            value: exhaustion,
            rationale: "Effective exhaustion",
          },
        };
      } else {
        args.preExam.analysis.treatmentAnalysis = [];
        args.steering.steering.addedTreatments = [
          {
            id: addedId,
            treatmentId: null,
            treatment: "Physician option",
            category: "conservative",
            assessments: {
              strain: { applicability, rationale: "Physician judgment" },
            },
            exhaustion,
            exhaustionRationale: "Physician judgment",
          },
        ];
      }
      const review =
        buildRefinedAnalysisInputSnapshot(args).input.reviewedAnalysis;
      const message = `${source}: ${applicability}, ${exhaustion}`;
      assert.equal(
        review.treatmentIssues.length,
        expected === "issue" ? 1 : 0,
        message,
      );
      assert.equal(
        review.treatmentContext.length,
        expected === "context" ? 1 : 0,
        message,
      );
      assert.deepEqual(review.treatmentNotes, [], message);
    }
  }
});

test("omitted assessments retain explicit physician notes with treatment and diagnosis context", () => {
  const args = fixture();
  args.preExam.analysis.treatmentAnalysis[0].assessments[1].aiApplicability =
    "not_applicable";
  args.steering.steering.treatments[rowId] = {
    note: "Treatment-level note",
    exhaustion: { action: "agree", note: "Course reviewed with patient" },
    assessments: {
      disc_herniation: {
        applicability: {
          action: "agree",
          note: "Does not address this diagnosis",
        },
      },
    },
  };
  const review = buildRefinedAnalysisInputSnapshot(args).input.reviewedAnalysis;
  assert.deepEqual(review.treatmentIssues, []);
  assert.deepEqual(review.treatmentContext, [
    {
      id: rowId,
      treatment: "Physical therapy",
      canonicalDx: "strain",
      recordDetail: "Two visits",
    },
  ]);
  assert.deepEqual(review.treatmentNotes, [
    {
      id: rowId,
      treatment: "Physical therapy",
      canonicalDx: null,
      field: "treatment",
      note: "Treatment-level note",
    },
    {
      id: rowId,
      treatment: "Physical therapy",
      canonicalDx: null,
      field: "exhaustion",
      note: "Course reviewed with patient",
    },
    {
      id: rowId,
      treatment: "Physical therapy",
      canonicalDx: "disc_herniation",
      field: "applicability",
      note: "Does not address this diagnosis",
    },
  ]);
  args.steering.steering.treatments[rowId].disposition = "prune";
  const pruned = buildRefinedAnalysisInputSnapshot(args).input.reviewedAnalysis;
  assert.deepEqual(pruned.treatmentContext, []);
  assert.deepEqual(pruned.treatmentNotes, []);
});

test("an active shared row retains omitted-diagnosis notes without duplicating its row note", () => {
  const args = fixture();
  args.steering.steering.treatments[rowId] = {
    note: "Keep this row note",
    assessments: {
      strain: {
        applicability: {
          action: "override",
          value: "unclear",
          rationale: "Pain generator unclear",
        },
      },
      disc_herniation: {
        applicability: { action: "agree", note: "Reviewed the course" },
      },
    },
  };
  const review = buildRefinedAnalysisInputSnapshot(args).input.reviewedAnalysis;
  assert.equal(review.treatmentIssues[0].physicianNote, "Keep this row note");
  assert.deepEqual(review.treatmentNotes, [
    {
      id: rowId,
      treatment: "Physical therapy",
      canonicalDx: "disc_herniation",
      field: "applicability",
      note: "Reviewed the course",
    },
  ]);
});

test("snapshots require the current reviewed-analysis shape", () => {
  const args = fixture();
  args.preExam.analysis.treatmentAnalysis[0].assessments[0].aiApplicability =
    "unclear";
  const snapshot = buildRefinedAnalysisInputSnapshot(args);
  const review = snapshot.input.reviewedAnalysis;
  snapshot.input.reviewedAnalysis = {
    treatments: review.treatmentIssues,
    inconsistencies: review.inconsistencies,
    evidenceGaps: review.evidenceGaps,
    physicianNotes: review.physicianNotes,
  };
  assert.equal(refinedAnalysisInputSnapshotSchema.safeParse(snapshot).success, false);
  assert.throws(() => buildRefinedAnalysisUserPrompt(snapshot.input));
});

test("diagnoses excluded from the list leave the scope and the treatment review", () => {
  const args = fixture();
  args.diagnoses.diagnoses[1] = {
    ...args.diagnoses.diagnoses[1],
    status: "not_supported",
    reason: "No radicular findings",
  };
  const snapshot = buildRefinedAnalysisInputSnapshot(args);
  assert.deepEqual(snapshot.input.scope.diagnoses, ["strain"]);
  for (const row of snapshot.fullReviewedAnalysis.treatments)
    assert.deepEqual(
      row.assessments.map((a) => a.canonicalDx),
      ["strain"],
    );

  args.diagnoses.diagnoses[0] = { ...args.diagnoses.diagnoses[0], status: "not_evaluated" };
  assert.throws(() => buildRefinedAnalysisInputSnapshot(args), {
    name: "MissingPrerequisiteError",
  });
});

test("taxonomy rows carry their ladder category", () => {
  const snapshot = buildRefinedAnalysisInputSnapshot(fixture());
  assert.equal(snapshot.fullReviewedAnalysis.treatments[0].category, "conservative");
});
