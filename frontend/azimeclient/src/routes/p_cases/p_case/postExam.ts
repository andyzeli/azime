import { useQuery } from "@tanstack/react-query";
import type { RecordReviewInputSnapshot, Region } from "@azime/contracts";
import {
  caseSummaryQueryOptions,
  physicianSteeringQueryOptions,
  regionDiagnosesQueryOptions,
  visitQueryOptions,
} from "../../cases/queries";

// What changed since the post-exam analysis (pass 4) or its record-review sibling froze
// its inputs; the same checks the report readiness makes on the backend. Empty = the
// analysis is current. Record reviews have no visit.
export function usePostExamChanges(
  caseId: string,
  region: Region,
  basedOn:
    | (RecordReviewInputSnapshot["basedOn"] & { visitDocumentationRevision?: number })
    | undefined
) {
  const { data: diagnoses } = useQuery(regionDiagnosesQueryOptions(caseId, region));
  const { data: visit } = useQuery(visitQueryOptions(caseId));
  const { data: caseSummary } = useQuery(caseSummaryQueryOptions(caseId));
  const { data: steering } = useQuery(
    physicianSteeringQueryOptions(caseId, region, basedOn?.preExamAnalysisUpdatedAt)
  );
  if (!basedOn) return [];
  return [
    diagnoses && diagnoses.revision !== basedOn.diagnosesRevision && "diagnoses",
    steering &&
      (steering.id !== basedOn.physicianSteeringId ||
        steering.revision !== basedOn.physicianSteeringRevision) &&
      "treatment review",
    basedOn.visitDocumentationRevision !== undefined &&
      visit &&
      visit.revision !== basedOn.visitDocumentationRevision &&
      "visit",
    caseSummary && caseSummary.id !== basedOn.caseSummaryId && "case summary",
  ].filter((x): x is string => !!x);
}
