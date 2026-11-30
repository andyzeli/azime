import { getProviderDisciplineLabel, type ProviderDiscipline } from "./providers.js";
import type { DocumentType } from "./records.js";
import type { StoredExtraction } from "./recordExtractions.js";

// How a record is named wherever it is listed: the records timeline and the
// report's Documents Reviewed addendum.

export const documentTypeLabels: Record<DocumentType, string> = {
  encounter: "Encounter",
  therapy_note: "Therapy note",
  imaging_report: "Imaging report",
  surgery_report: "Surgery report",
  intervention_report: "Intervention report",
  incident_report: "Incident report",
  job_description: "Job description",
  workstatus: "Work status",
  legal_summary: "Legal summary",
  generic: "Document",
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const join = (values: string[], separator: string) =>
  values.map((v) => v.trim()).filter(Boolean).join(separator);

export function recordTitle(record: {
  documentType: DocumentType;
  discipline: ProviderDiscipline | null | undefined;
  name: string | null | undefined;
  metadata: unknown;
}): string {
  const disciplineLabel = record.discipline
    ? getProviderDisciplineLabel(record.discipline)
    : null;
  const metadata = (record.metadata ?? {}) as Record<string, unknown>;
  const fallback = record.name?.trim() || documentTypeLabels[record.documentType];
  switch (record.documentType) {
    case "encounter":
      return `${disciplineLabel || "Provider"} Visit`;
    case "therapy_note":
      return disciplineLabel || "Therapy";
    case "imaging_report":
      return join([text(metadata.modality), text(metadata.region)], " ") || fallback;
    case "intervention_report":
      return "Intervention";
    case "surgery_report":
      return "Surgery";
    case "workstatus":
      return "Work status";
    default:
      return fallback;
  }
}

const workStatusLabels = {
  full_duty: "Full duty",
  modified_duty: "Modified duty",
  off_work: "Off work",
  unknown: "",
};

export type RecordWithExtraction = {
  [T in DocumentType]: { documentType: T; extraction: StoredExtraction<T> | null };
}[DocumentType];

// Short qualifiers from the extraction, e.g. "Follow-up" or the procedure performed.
export function recordTags(record: RecordWithExtraction): string[] {
  if (!record.extraction) return [];
  const tags = (() => {
    switch (record.documentType) {
      case "encounter":
        return [record.extraction.visitType === "initial_visit" ? "Initial" : "Follow-up"];
      case "intervention_report": {
        const { name, bodySite } = record.extraction;
        // Procedure names often already carry the site.
        return [name.toLowerCase().includes(bodySite.trim().toLowerCase()) ? name : join([name, bodySite], ", ")];
      }
      case "surgery_report":
        return record.extraction.proceduresPerformed.map((p) => p.name);
      case "workstatus":
        return [workStatusLabels[record.extraction.status]];
      case "job_description":
        return [record.extraction.jobTitle];
      default:
        return [];
    }
  })();
  return tags.map((t) => t.trim()).filter(Boolean);
}
