import {
  emptyRegionOpinions,
  injuryCausationCheck,
  remainingCareCandidates,
  type CaseInjury,
  type ReportInputResponse,
  type Region,
  type ReportBlocker,
} from "@azime/contracts";
import { getCaseOpinions } from "./caseOpinionsQueries.js";
import { getStoredCaseSummary } from "./caseSummaryQueries.js";
import { getPhysicianSteering } from "./physicianSteeringQueries.js";
import { getStoredRecordReviewAnalysis } from "./recordReviewAnalysisQueries.js";
import { getRegionDiagnosisList } from "./regionDiagnosesQueries.js";

// Record-review counterpart of the report readiness: each region needs a current record
// review analysis, remaining care decided, and causation stated for every injury.
export async function getRecordReviewReportInput(patientCase: {
  id: number;
  regions: Region[];
  injuries: CaseInjury[];
}): Promise<ReportInputResponse> {
  const caseId = patientCase.id;
  const [caseSummary, opinions] = await Promise.all([
    getStoredCaseSummary(caseId),
    getCaseOpinions(caseId),
  ]);
  const blockers: ReportBlocker[] = [];
  if (!caseSummary)
    blockers.push({ region: null, message: "Generate the case summary.", tab: "summary" });
  if (!patientCase.regions.length)
    blockers.push({ region: null, message: "The case has no regions.", tab: "summary" });

  for (const region of patientCase.regions) {
    const block = (message: string) => blockers.push({ region, message, tab: "mmi" });
    const [stored, list, steering] = await Promise.all([
      getStoredRecordReviewAnalysis(caseId, region),
      getRegionDiagnosisList(caseId, region),
      getPhysicianSteering(caseId, region),
    ]);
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
    if (causation.length) block(causation[0]!);
  }

  // TODO(record review step 3): assemble the record-review report input.
  if (!blockers.length)
    blockers.push({ region: null, message: "Record review reports are not built yet.", tab: "mmi" });
  return { input: null, blockers };
}
