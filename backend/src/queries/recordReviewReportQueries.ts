import { inArray } from "drizzle-orm";
import {
  emptyRegionOpinions,
  injuryCausationCheck,
  recordReviewReportInputSchema,
  remainingCareCandidates,
  steeringMatchesAnalysis,
  type CaseInjury,
  type RecordReviewReportInput,
  type Region,
  type ReportBlocker,
  type ReportCareForUnsupportedDiagnosis,
  type ReportInputResponse,
} from "@azime/contracts";
import { db } from "../db/index.js";
import { Treatments } from "../db/schema.js";
import { careForUnsupportedDiagnoses } from "../report/careForUnsupportedDiagnoses.js";
import { collapseMedications } from "../report/history.js";
import { reportTreatments } from "../report/input.js";
import {
  careMarkedExhausted,
  careMarkedInappropriate,
  remainingCurativeCare,
  remainingMaintenanceCare,
} from "../report/inputs/treatments.js";
import { getCanonicalDiagnoses } from "./canonicalDiagnosesQueries.js";
import { getCaseOpinions } from "./caseOpinionsQueries.js";
import { getStoredCaseSummary } from "./caseSummaryQueries.js";
import { getCompletedStudies } from "./completedStudies.js";
import { getMedicationHistory } from "./medicationHistory.js";
import { getPhysicianSteering } from "./physicianSteeringQueries.js";
import { getStoredPreExamAnalysis } from "./preExamAnalysisQueries.js";
import { getStoredRecordReviewAnalysis } from "./recordReviewAnalysisQueries.js";
import { getRegionDiagnosisList } from "./regionDiagnosesQueries.js";
import { getWorkStatusHistory } from "./workStatusHistory.js";

type RegionDiscussion = RecordReviewReportInput["discussion"]["regions"][number];

// "2026-12-10" in the practice's time zone, as the PDF prints dates.
const practiceDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

// Record-review counterpart of the report input: each region needs a current record
// review analysis, remaining care decided, and causation stated for every injury.
export async function getRecordReviewReportInput(patientCase: {
  id: number;
  regions: Region[];
  injuries: CaseInjury[];
  referralQuestions: string[];
}): Promise<ReportInputResponse> {
  const caseId = patientCase.id;
  const [caseSummary, opinions, studies, workStatus, medications] = await Promise.all([
    getStoredCaseSummary(caseId),
    getCaseOpinions(caseId),
    getCompletedStudies(caseId),
    getWorkStatusHistory(caseId),
    getMedicationHistory(caseId),
  ]);
  const blockers: ReportBlocker[] = [];
  if (!caseSummary)
    blockers.push({ region: null, message: "Generate the case summary.", tab: "summary" });
  if (!patientCase.regions.length)
    blockers.push({ region: null, message: "The case has no regions.", tab: "summary" });
  if (!patientCase.injuries.length)
    blockers.push({ region: null, message: "Add the injuries to the case.", tab: "summary" });

  const savedCollateral = opinions?.opinions.collateralContext?.trim() || null;
  const regions = [];
  for (const region of patientCase.regions) {
    const block = (message: string) => blockers.push({ region, message, tab: "mmi" });
    const [stored, list, steering, canonical] = await Promise.all([
      getStoredRecordReviewAnalysis(caseId, region),
      getRegionDiagnosisList(caseId, region),
      getPhysicianSteering(caseId, region),
      getCanonicalDiagnoses(region),
    ]);
    const label = (dx: string) => canonical.find((d) => d.canonicalDx === dx)?.label ?? dx;
    // Re-extraction can add a working diagnosis without a new revision.
    const undecided = list.diagnoses.filter((d) => d.status === "working").length;
    if (undecided) {
      blockers.push({
        region,
        message: `Decide ${undecided} diagnos${undecided === 1 ? "is" : "es"}, then re-run the record review analysis.`,
        tab: "analysis",
      });
      continue;
    }
    if (!stored?.analysis) {
      block("Run the record review analysis.");
      continue;
    }
    const { input, basedOn } = stored.inputSnapshot;
    const changed = [
      list.revision !== basedOn.diagnosesRevision && "diagnoses",
      steering?.revision !== basedOn.physicianSteeringRevision && "treatment review",
      caseSummary?.id !== basedOn.caseSummaryId && "case summary",
      JSON.stringify(input.caseContext.injuries) !== JSON.stringify(patientCase.injuries) &&
        "injuries",
      (input.collateralContext ?? null) !== savedCollateral &&
        "deposition / collateral context",
    ].filter(Boolean);
    if (changed.length) {
      block(`The ${changed.join(", ")} changed since the record review analysis ran. Re-run it.`);
      continue;
    }
    const regionOpinions = opinions?.opinions.regions[region] ?? emptyRegionOpinions();
    const candidates = remainingCareCandidates(input.reviewedTreatmentAnalysis);
    if (candidates.some((c) => !regionOpinions.remainingCare[c.treatment.id])) {
      block("Decide remaining care.");
      continue;
    }
    const causation = injuryCausationCheck(
      regionOpinions,
      input.diagnoses.map((d) => d.canonicalDx),
      input.caseContext.injuries.map((i) => i.id),
    );
    if (causation.length) {
      block(causation[0]!);
      continue;
    }

    // Report-only history, as in the exam report: the supported-only input lacks it.
    let unsupportedCare: ReportCareForUnsupportedDiagnosis[] = [];
    if (list.diagnoses.some((d) => d.status === "not_supported")) {
      const preExam = await getStoredPreExamAnalysis(caseId, region);
      if (
        !preExam?.analysis ||
        preExam.id !== basedOn.preExamAnalysisId ||
        preExam.updatedAt.toISOString() !== basedOn.preExamAnalysisUpdatedAt ||
        !steering ||
        steering.id !== basedOn.physicianSteeringId ||
        !steeringMatchesAnalysis(steering.steering, {
          id: preExam.id,
          updatedAt: preExam.updatedAt.toISOString(),
        })
      ) {
        block("The treatment analysis changed since the record review analysis ran. Re-run it.");
        continue;
      }
      unsupportedCare = careForUnsupportedDiagnoses(
        preExam.analysis,
        steering.steering,
        list.diagnoses,
        label,
      );
    }
    regions.push({ region, stored, input, list, label, regionOpinions, unsupportedCare });
  }
  if (blockers.length || !regions.length) return { input: null, blockers };

  const treatmentIds = [
    ...new Set(
      regions.flatMap((r) =>
        r.input.reviewedTreatmentAnalysis.treatments.flatMap((t) =>
          t.treatmentId ? [t.treatmentId] : [],
        ),
      ),
    ),
  ];
  const categories = new Map(
    (treatmentIds.length
      ? await db
          .select({ id: Treatments.id, category: Treatments.category })
          .from(Treatments)
          .where(inArray(Treatments.id, treatmentIds))
      : []
    ).map((t) => [t.id, t.category]),
  );

  // Every region's analysis matches the current case summary, injuries, and collateral
  // context, so any one supplies the case-level material.
  const shared = regions[0]!.input;
  const input = recordReviewReportInputSchema.parse({
    schemaVersion: "rr-report-v1",
    variant: "record_review",
    referralQuestions: patientCase.referralQuestions,
    intro: {
      ...shared.caseContext,
      reviewDate: practiceDate(
        regions.map((r) => r.stored.updatedAt).sort().at(-1)!,
      ),
    },
    background: {
      recordedMedications: collapseMedications(medications),
      psychosocialFactors: shared.caseSummary.psychosocialFactors,
      pastMedicalHistory: shared.pastMedicalHistory.map(({ recordId: _, ...h }) => h),
    },
    historyOfPresentIllness: {
      incidentNarrative: shared.caseSummary.incidentNarrative,
      caseWideSummary: shared.caseSummary.caseWideSummary,
    },
    imaging: studies.map((s) => ({
      date: s.date,
      modality: s.modality,
      bodySite: s.bodySite,
      impression: s.radiologistImpression,
    })),
    workStatus: workStatus.map(({ date, status, restrictions }) => ({
      documentedOn: date,
      status,
      restrictions,
    })),
    diagnoses: regions.map((r) => ({
      region: r.region,
      diagnoses: r.list.diagnoses.flatMap((d) =>
        d.status === "working"
          ? []
          : [{ label: r.label(d.canonicalDx), status: d.status, reason: d.reason }],
      ),
    })),
    collateral_context: shared.collateralContext ?? null,
    discussion: {
      regions: regions.map((r): RegionDiscussion => {
        const analysis = r.stored.analysis!;
        const treatments = reportTreatments(
          r.input.reviewedTreatmentAnalysis,
          r.regionOpinions.remainingCare,
          r.label,
          categories,
        );
        return {
          region: r.region,
          care_marked_inappropriate: careMarkedInappropriate(treatments),
          care_for_unsupported_diagnoses: r.unsupportedCare,
          care_marked_exhausted: careMarkedExhausted(treatments),
          remaining_curative_care: remainingCurativeCare(treatments),
          remaining_maintenance_care: remainingMaintenanceCare(treatments),
          patient_subjective_trajectory: analysis.trajectory.subjective,
          patient_objective_trajectory: analysis.trajectory.objective,
          patient_functional_trajectory: analysis.trajectory.functional,
          residual_status: analysis.residualStatus,
          injuries: r.input.caseContext.injuries.map(({ id, ...injury }) => {
            const evidence = analysis.injuries.find((i) => i.injuryId === id)!;
            return {
              ...injury,
              before: evidence.before,
              after: evidence.after,
              supporting_evidence: evidence.supporting,
              opposing_evidence: evidence.opposing,
              causation: r.input.diagnoses.map((d) => ({
                diagnosis: d.label,
                ...r.regionOpinions.injuryCausation![d.canonicalDx]![id]!,
              })),
            };
          }),
          physician_context: r.input.physicianContext,
        };
      }),
    },
  });
  return { blockers: [], input };
}
