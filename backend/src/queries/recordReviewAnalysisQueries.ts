import { and, desc, eq, isNull } from "drizzle-orm";
import {
  recordReviewAnalysisResponseSchema,
  recordReviewInputSnapshotSchema,
  resolvePreExamReview,
  storedRecordReviewAnalysisSchema,
  type Region,
  type StoredRecordReviewAnalysis,
} from "@azime/contracts";
import { db } from "../db/index.js";
import { CaseRecordReviewAnalysis, PatientCase } from "../db/schema.js";
import { blocker } from "../ai/postExamInputSnapshot.js";
import {
  ladderCategories,
  projectFullReviewedAnalysis,
  scopeReview,
} from "../ai/refinedAnalysisInputSnapshot.js";
import { MissingPrerequisiteError } from "../errors/missingPrerequisiteError.js";
import { getCanonicalDiagnoses } from "./canonicalDiagnosesQueries.js";
import { getCaseOpinions } from "./caseOpinionsQueries.js";
import { getStoredCaseSummary } from "./caseSummaryQueries.js";
import { getPastMedicalHistory } from "./pastMedicalHistory.js";
import { getPhysicianSteering } from "./physicianSteeringQueries.js";
import { getStoredPreExamAnalysis } from "./preExamAnalysisQueries.js";
import { getRegionDiagnosisList } from "./regionDiagnosesQueries.js";

const toResponse = (row: CaseRecordReviewAnalysis) =>
  recordReviewAnalysisResponseSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });

export async function getStoredRecordReviewAnalysis(
  caseId: number,
  region: Region,
  snapshotId?: number,
) {
  const row = await db.query.CaseRecordReviewAnalysis.findFirst({
    where: and(
      eq(CaseRecordReviewAnalysis.caseId, caseId),
      eq(CaseRecordReviewAnalysis.region, region),
      snapshotId === undefined ? undefined : eq(CaseRecordReviewAnalysis.id, snapshotId),
    ),
    orderBy: [desc(CaseRecordReviewAnalysis.id)],
  });
  return row ? toResponse(row) : null;
}

// Same gate and treatment scope as the post-exam snapshot; the visit is replaced by the
// records' past medical history, case-wide collateral context, and region-specific context.
export async function createRecordReviewSnapshot(
  caseId: number,
  region: Region,
  physicianContext: string | null,
) {
  const [
    patientCase,
    caseSummary,
    preExam,
    steering,
    diagnoses,
    canonical,
    pastMedicalHistory,
    opinions,
  ] = await Promise.all([
    db.query.PatientCase.findFirst({ where: eq(PatientCase.id, caseId) }),
    getStoredCaseSummary(caseId),
    getStoredPreExamAnalysis(caseId, region),
    getPhysicianSteering(caseId, region),
    getRegionDiagnosisList(caseId, region),
    getCanonicalDiagnoses(region),
    getPastMedicalHistory(caseId),
    getCaseOpinions(caseId),
  ]);
  if (!patientCase) throw new MissingPrerequisiteError("Case not found");
  if (patientCase.track !== "record_review")
    throw new MissingPrerequisiteError("This case is an examination; run the post-exam analysis");
  if (!caseSummary) throw new MissingPrerequisiteError("Generate the case summary first");
  if (!preExam?.analysis || !preExam.inputSnapshot || !steering)
    throw new MissingPrerequisiteError("Run the treatment analysis for this region first");

  const dxLabel = (dx: string) => canonical.find((d) => d.canonicalDx === dx)?.label ?? dx;
  const reason = blocker(
    diagnoses,
    preExam.inputSnapshot.scope.diagnoses,
    { id: preExam.id, updatedAt: preExam.updatedAt.toISOString(), analysis: preExam.analysis },
    steering,
    dxLabel,
  );
  if (reason) throw new MissingPrerequisiteError(reason);

  const supported = diagnoses.diagnoses
    .filter((d) => d.status === "supported")
    .map((d) => d.canonicalDx);
  const snapshot = recordReviewInputSnapshotSchema.parse({
    input: {
      caseContext: { caseType: patientCase.caseType, injuries: patientCase.injuries },
      region,
      diagnoses: supported.map((canonicalDx) => ({ canonicalDx, label: dxLabel(canonicalDx) })),
      caseSummary: caseSummary.summary,
      reviewedTreatmentAnalysis: projectFullReviewedAnalysis(
        scopeReview(resolvePreExamReview(preExam.analysis, steering.steering), supported),
        ladderCategories(preExam.inputSnapshot.ladder),
      ),
      pastMedicalHistory,
      collateralContext: opinions?.opinions.collateralContext?.trim() || null,
      physicianContext: physicianContext?.trim() || null,
    },
    basedOn: {
      caseSummaryId: caseSummary.id,
      preExamAnalysisId: preExam.id,
      preExamAnalysisUpdatedAt: preExam.updatedAt.toISOString(),
      physicianSteeringId: steering.id,
      physicianSteeringRevision: steering.revision,
      diagnosesRevision: diagnoses.revision,
    },
  });
  const [saved] = await db
    .insert(CaseRecordReviewAnalysis)
    .values({ caseId, region, inputSnapshot: snapshot })
    .returning();
  return toResponse(saved!);
}

export async function saveRecordReviewAnalysis(
  caseId: number,
  region: Region,
  snapshotId: number,
  analysis: StoredRecordReviewAnalysis,
) {
  const [stored] = await db
    .update(CaseRecordReviewAnalysis)
    .set({ analysis: storedRecordReviewAnalysisSchema.parse(analysis), updatedAt: new Date() })
    .where(
      and(
        eq(CaseRecordReviewAnalysis.id, snapshotId),
        eq(CaseRecordReviewAnalysis.caseId, caseId),
        eq(CaseRecordReviewAnalysis.region, region),
        isNull(CaseRecordReviewAnalysis.analysis),
      ),
    )
    .returning();
  if (!stored)
    throw new MissingPrerequisiteError("Snapshot is missing or already analyzed. Run it again");
  return toResponse(stored);
}
