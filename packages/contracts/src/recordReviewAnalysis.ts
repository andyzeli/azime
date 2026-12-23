import { z } from "zod";
import { pastMedicalHistorySchema } from "./caseSummary.js";
import { postExamInputSchema } from "./postExamAnalysis.js";
import { regionSchema } from "./regions.js";
import { trajectorySchema } from "./refinedAnalysis.js";

// Record-review sibling of the post-exam analysis (pass 4): the same per-region course
// analysis without an examination, plus the evidence on each injury's contribution.

// Pass 4 input without the visit; past medical history, case-wide collateral/deposition
// context, and region-specific physician context stand in for what the exam would have added.
export const recordReviewInputSchema = postExamInputSchema
  .omit({ visit: true })
  .extend({
    pastMedicalHistory: pastMedicalHistorySchema,
    // Case-wide deposition testimony or other non-medical collateral context (optional
    // for backward compatibility with existing stored snapshots).
    collateralContext: z.string().trim().nullable().optional().default(null),
    // Free text the physician adds for this region's run: anything pertinent the records lack.
    physicianContext: z.string().trim().nullable(),
  });
export type RecordReviewInput = z.infer<typeof recordReviewInputSchema>;

export const recordReviewInputSnapshotSchema = z.object({
  input: recordReviewInputSchema,
  basedOn: z.object({
    caseSummaryId: z.number().int().positive(),
    preExamAnalysisId: z.number().int().positive(),
    preExamAnalysisUpdatedAt: z.iso.datetime(),
    physicianSteeringId: z.number().int().positive(),
    physicianSteeringRevision: z.number().int().positive(),
    diagnosesRevision: z.number().int().nonnegative(),
  }),
});
export type RecordReviewInputSnapshot = z.infer<typeof recordReviewInputSnapshotSchema>;

const evidenceList = (what: string) =>
  z
    .array(z.string())
    .describe(
      `${what} One finding per item, naming the record (provider and date) it comes from.`,
    );

export const recordReviewAnalysisSchema = z.object({
  trajectory: z
    .object({
      subjective: trajectorySchema.describe(
        "Change in patient-reported symptoms through the last record. Persistent symptoms do not by themselves establish worsening function or objective findings.",
      ),
      functional: trajectorySchema.describe(
        "Change in activities, work capacity, and limitations through the last record. Preserve whether function was reported, observed, or restricted by a clinician; a work restriction alone does not establish actual capacity.",
      ),
      objective: trajectorySchema.describe(
        "Change in examination findings, measurements and imaging through the last record. Account for comparability between observations.",
      ),
    })
    .describe(`
    The region's course through the last record, across all injuries. Assess each
    component independently; they may differ without being contradictory. Use dates
    rather than array order, and name where an injury date changes the course. There is
    no examination: the last record is the latest evidence.
  `),
  injuries: z
    .array(
      z.object({
        injuryId: z.string().describe("The injury's id from caseContext.injuries."),
        before: z
          .string()
          .describe(
            "The region's documented condition immediately before this injury: symptoms, findings, function and care. Say plainly when no records cover that period.",
          ),
        after: z
          .string()
          .describe(
            "What the records document changed after this injury, and when: new or increased symptoms, findings, imaging, care, and function.",
          ),
        supporting: evidenceList(
          "Findings supporting that this injury caused or aggravated the region's supported diagnoses.",
        ),
        opposing: evidenceList(
          "Findings against this injury's contribution, e.g. unchanged findings, the same complaints and care before it, a later intervening event, a delayed onset without explanation.",
        ),
      }),
    )
    .describe(
      "One entry per injury in caseContext.injuries, in the same order. Report the evidence on each injury's contribution to this region; do not decide causation or apportion. When injuries are close together, say where the records cannot separate their effects.",
    ),
  plateauEvidence: z
    .object({
      supporting: evidenceList(
        "Findings indicating the condition has stabilized and further meaningful improvement is unlikely, e.g. comparable findings across dates, exhausted treatment without further gains.",
      ),
      opposing: evidenceList(
        "Findings indicating the condition is still changing or could still meaningfully improve, e.g. recent improvement, applicable treatment that is not exhausted.",
      ),
    })
    .describe(
      "Evidence for and against a plateau as of the last record, the basis for residual symptoms and limitations. Report what the evidence shows; do not weigh it here.",
    ),
  residualStatus: z
    .string()
    .describe(
      "The residual symptoms and functional limitations as of the last record, with its date, and how far that is from the documented pre-injury baseline. Say how old the latest evidence is.",
    ),
});
export const recordReviewAnalysisProviderSchema = z.enum(["gemini", "openai", "claude"]);
export const storedRecordReviewAnalysisSchema = recordReviewAnalysisSchema.extend({
  schemaVersion: z.literal("rr-v1"),
  sourceMetadata: z.object({
    provider: recordReviewAnalysisProviderSchema,
    model: z.string().min(1),
  }),
});
export type RecordReviewAnalysisOutput = z.infer<typeof recordReviewAnalysisSchema>;
export type RecordReviewAnalysisProvider = z.infer<typeof recordReviewAnalysisProviderSchema>;
export type StoredRecordReviewAnalysis = z.infer<typeof storedRecordReviewAnalysisSchema>;

export const takeRecordReviewSnapshotRequestSchema = z.object({
  physicianContext: recordReviewInputSchema.shape.physicianContext,
});
export const generateRecordReviewAnalysisRequestSchema = z.object({
  snapshotId: z.number().int().positive(),
});
export const recordReviewAnalysisResponseSchema = z.object({
  id: z.number().int().positive(),
  caseId: z.number().int().positive(),
  region: regionSchema,
  inputSnapshot: recordReviewInputSnapshotSchema,
  analysis: storedRecordReviewAnalysisSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type RecordReviewAnalysisResponse = z.infer<typeof recordReviewAnalysisResponseSchema>;
