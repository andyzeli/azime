import assert from "node:assert/strict";
import test from "node:test";
import {
  caseOpinionsSchema,
  recordReviewInputSchema,
  recordReviewReportInputSchema,
} from "@azime/contracts";
import { recordReviewAnalysisSystemPrompt } from "../dist/ai/recordReviewAnalysisPrompt.js";
import { recordReviewSystemPrompt } from "../dist/ai/reportPrompts/recordReview.js";

const longText = "Deposition excerpt. ".repeat(400).trim(); // ~8,000 chars
const injuryUuid = "11111111-1111-4111-8111-111111111111";

const baseRecordReviewInput = () => ({
  caseContext: {
    caseType: "civil",
    injuries: [
      {
        id: injuryUuid,
        date: "2024-03-10",
        type: "specific",
        description: "Rear-end collision",
      },
    ],
  },
  region: "lumbar_spine",
  diagnoses: [{ canonicalDx: "lumbar_strain", label: "Lumbar strain" }],
  caseSummary: {
    schemaVersion: "v2",
    incidentNarrative: "Rear-end collision on 2024-03-10.",
    caseWideSummary: "Conservative lumbar care following MVC with documented improvement.",
    statusTimeline: [],
    psychosocialFactors: "None documented.",
    sourceMetadata: { provider: "gemini", model: "gemini-3.8-flash", sourceRecordCount: 1 },
  },
  reviewedTreatmentAnalysis: {
    treatments: [],
    evidenceGaps: [],
    inconsistencies: [],
    physicianNotes: "",
  },
  pastMedicalHistory: [],
  physicianContext: null,
});

const baseReportInput = () => ({
  schemaVersion: "rr-report-v1",
  variant: "record_review",
  referralQuestions: ["Did the 2024-03-10 incident cause the lumbar diagnosis?"],
  intro: {
    caseType: "civil",
    injuries: [
      {
        id: injuryUuid,
        date: "2024-03-10",
        type: "specific",
        description: "Rear-end collision",
      },
    ],
    reviewDate: "2026-12-23",
  },
  background: {
    recordedMedications: [],
    psychosocialFactors: "None documented.",
    pastMedicalHistory: [],
  },
  historyOfPresentIllness: {
    incidentNarrative: "Rear-end collision on 2024-03-10.",
    caseWideSummary: "Conservative lumbar care following MVC.",
  },
  imaging: [],
  workStatus: [],
  diagnoses: [
    {
      region: "lumbar_spine",
      diagnoses: [{ label: "Lumbar strain", status: "supported", reason: null }],
    },
  ],
  discussion: {
    regions: [
      {
        region: "lumbar_spine",
        care_marked_inappropriate: [],
        care_for_unsupported_diagnoses: [],
        care_marked_exhausted: [],
        remaining_curative_care: [],
        remaining_maintenance_care: [],
        patient_subjective_trajectory: {
          direction: "Improving",
          evidenceQuality: "Moderate",
          interpretation: "Symptoms improved over time.",
        },
        patient_objective_trajectory: {
          direction: "Stable",
          evidenceQuality: "Moderate",
          interpretation: "Objective exam remained unremarkable.",
        },
        patient_functional_trajectory: {
          direction: "Improving",
          evidenceQuality: "Moderate",
          interpretation: "Returned to usual activities.",
        },
        residual_status: "Mild intermittent ache at last visit.",
        injuries: [
          {
            date: "2024-03-10",
            type: "specific",
            description: "Rear-end collision",
            before: "No prior lumbar records.",
            after: "Acute lumbar pain documented.",
            supporting_evidence: ["ED note 2024-03-10 documented acute onset."],
            opposing_evidence: [],
            causation: [
              {
                diagnosis: "Lumbar strain",
                relationship: "caused",
                aggravation: null,
                note: "",
              },
            ],
          },
        ],
        physician_context: null,
      },
    ],
  },
});

test("caseOpinionsSchema accepts uncapped case-wide collateralContext", () => {
  assert.ok(longText.length > 5000);
  const parsed = caseOpinionsSchema.parse({
    regions: {},
    collateralContext: `  ${longText}  `,
  });
  assert.equal(parsed.collateralContext, longText);

  const withoutCollateral = caseOpinionsSchema.parse({ regions: {} });
  assert.equal(withoutCollateral.collateralContext, undefined);
});

test("recordReviewInputSchema stays backward-compatible and allows long context fields", () => {
  // Legacy snapshot without collateralContext defaults cleanly to null
  const legacy = recordReviewInputSchema.parse(baseRecordReviewInput());
  assert.equal(legacy.collateralContext, null);

  // New snapshot accepts >5,000 chars in both collateralContext and physicianContext
  const withLongContexts = recordReviewInputSchema.parse({
    ...baseRecordReviewInput(),
    collateralContext: longText,
    physicianContext: longText,
  });
  assert.equal(withLongContexts.collateralContext, longText);
  assert.equal(withLongContexts.physicianContext, longText);
});

test("recordReviewReportInputSchema accepts legacy and collateral_context payloads", () => {
  const legacy = recordReviewReportInputSchema.parse(baseReportInput());
  assert.equal(legacy.collateral_context, undefined);

  const withCollateral = recordReviewReportInputSchema.parse({
    ...baseReportInput(),
    collateral_context: longText,
  });
  assert.equal(withCollateral.collateral_context, longText);
});

test("record review prompts instruct attributing collateral testimony separately from medical records", () => {
  assert.match(recordReviewAnalysisSystemPrompt, /'collateralContext'/);
  assert.match(recordReviewAnalysisSystemPrompt, /deposition/i);
  assert.match(recordReviewAnalysisSystemPrompt, /discrepancies/i);

  assert.match(recordReviewSystemPrompt, /'collateral_context'/);
  assert.match(recordReviewSystemPrompt, /deposition/i);
  assert.match(recordReviewSystemPrompt, /discrepancies/i);
});
