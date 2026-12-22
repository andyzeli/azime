import type { RecordWithParsedSummary } from "../../cases/queries";
import {
  documentTypeLabels,
  isNonPhysicianDiscipline,
  recordTitle,
  type DocumentType,
  type StoredExtraction,
} from "@azime/contracts";

// Matches backend HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD so timeline auto-hide
// and status-timeline rollup messaging stay aligned with Pass 2A/2B.
export const HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD = 8;

export function isConservativeCareRecord(
  record: Pick<RecordWithParsedSummary, "documentType" | "provider">
): boolean {
  return (
    record.documentType === "therapy_note" ||
    (record.provider?.discipline != null &&
      isNonPhysicianDiscipline(record.provider.discipline))
  );
}

export type EventKind =
  | "incident"
  | "visit"
  | "imaging"
  | "therapy"
  | "injection"
  | "procedure"
  | "work"
  | "surgery"
  | "document";

export type TimelineEvent = {
  id: string;
  recordId: number;
  kind: EventKind;
  date: string | null;
  name: string;
  detail: string;
  provider: string;
  isConservativeCare: boolean;
  extraction: ParsedRecord | null;
  summaryMessage: string | null;
};

const documentKinds: Record<DocumentType, EventKind> = {
  encounter: "visit",
  therapy_note: "therapy",
  imaging_report: "imaging",
  surgery_report: "surgery",
  intervention_report: "procedure",
  incident_report: "incident",
  job_description: "work",
  workstatus: "work",
  legal_summary: "document",
  generic: "document",
};

const join = (values: string[], separator = "; ") =>
  values
    .map((value) => value.trim())
    .filter(Boolean)
    .join(separator);
const workStatus = {
  full_duty: "Full duty",
  modified_duty: "Modified duty",
  off_work: "Off work",
  unknown: "Work status unknown",
};

// The query validates against documentType; this restores that relationship
// for TypeScript (its current query type exposes an uncorrelated summary union).
export type ParsedRecord = {
  [T in DocumentType]: { documentType: T; parsedSummary: StoredExtraction<T> };
}[DocumentType];

function extractionLine(record: RecordWithParsedSummary): string {
  const { documentType, parsedSummary: summary } = record as ParsedRecord;
  switch (documentType) {
    case "encounter":
      return (
        summary.chiefComplaint ||
        summary.assessment ||
        summary.historyOfPresentIllness
      );
    case "imaging_report":
      return (
        join(summary.radiologistImpression) ||
        join([summary.modality, summary.bodySite], " · ")
      );
    case "therapy_note":
      return (
        summary.therapistAssessment ||
        summary.historyOfPresentIllness ||
        join(summary.objectiveMetrics)
      );
    case "intervention_report":
      return join([
        join([summary.name, summary.bodySite], " · "),
        summary.immediate_response,
      ]);
    case "surgery_report":
      return (
        join(
          summary.proceduresPerformed.map((p) =>
            join([p.name, p.bodySite], " · ")
          )
        ) || summary.operativeFindings
      );
    case "incident_report":
      return summary.mechanismOfInjury || join(summary.initialReportedInjuries);
    case "workstatus":
      return join([workStatus[summary.status], ...summary.restrictions]);
    case "job_description":
      return join([
        summary.jobTitle,
        summary.exertionClassification,
        ...summary.requiredPhysicalDemands,
      ]);
    case "generic":
    case "legal_summary":
      return summary.summary;
  }
}
export function toTimelineEvent(
  record: RecordWithParsedSummary
): TimelineEvent {
  // Extracted strings may contain Markdown; the timeline shows a plain one-line preview.
  const detail = record.parsedSummary
    ? extractionLine(record)
        .replace(/\*\*|__|`/g, "")
        .replace(/^\s*(#+|[-*]|\d+\.)\s+/gm, "")
    : "";
  const title = recordTitle({
    documentType: record.documentType,
    discipline: record.provider?.discipline,
    name: record.name,
    metadata: record.metadata,
  });
  const summaryMessage = record.summaryParseError
    ? "Extraction could not be displayed: the stored summary does not match the current schema."
    : record.parsedSummary
      ? null
      : record.summaryStatus === "processing"
        ? "Extraction in progress."
        : record.summaryStatus === "failed"
          ? "Extraction failed."
          : "No structured extraction available yet.";
  const isInjection =
    record.documentType === "intervention_report" &&
    record.parsedSummary &&
    "treatmentType" in record.parsedSummary &&
    record.parsedSummary.treatmentType === "injection";

  return {
    id: String(record.id),
    recordId: record.id,
    kind: isInjection ? "injection" : documentKinds[record.documentType],
    date: record.eventDate,
    name: title || documentTypeLabels[record.documentType],
    detail: detail || summaryMessage || "No summary text documented.",
    provider: record.provider?.name ?? "",
    isConservativeCare: isConservativeCareRecord(record),
    extraction: record.parsedSummary ? (record as ParsedRecord) : null,
    summaryMessage,
  };
}

export function toTimeline(
  records: RecordWithParsedSummary[]
): TimelineEvent[] {
  return records.map(toTimelineEvent).sort((a, b) => {
    // Chronological, with undated records last and stable ordering on the same day.
    if (a.date === null) return b.date === null ? a.recordId - b.recordId : 1;
    if (b.date === null) return -1;
    return a.date.localeCompare(b.date) || a.recordId - b.recordId;
  });
}
