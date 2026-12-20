import type {
  CaseProviderDto,
  CompleteRecordUploadInput,
} from "@azime/contracts";

export type UploadDocumentType = CompleteRecordUploadInput["documentType"];

export type UploadFormFields = {
  providerId: string;
  modality: string;
  region: string;
  author: string;
  lawFirm: string;
};

export const emptyFormFields: UploadFormFields = {
  providerId: "",
  modality: "",
  region: "",
  author: "",
  lawFirm: "",
};

export const documentTypeOptions: Array<{
  value: UploadDocumentType;
  label: string;
}> = [
  { value: "encounter", label: "Encounter" },
  { value: "therapy_note", label: "Therapy note" },
  { value: "imaging_report", label: "Imaging report" },
  { value: "surgery_report", label: "Surgery report" },
  { value: "intervention_report", label: "Intervention report" },
  { value: "legal_summary", label: "Legal summary" },
  { value: "workstatus", label: "Work status / accommodation" },
  { value: "incident_report", label: "Incident report" },
  { value: "generic", label: "Other" },
];

export const eventDateLabel: Record<UploadDocumentType, string> = {
  encounter: "Date of service",
  therapy_note: "Therapy session date",
  imaging_report: "Imaging date",
  surgery_report: "Procedure date",
  intervention_report: "Intervention date",
  legal_summary: "Summary / letter date",
  workstatus: "Issued / effective date",
  incident_report: "Incident date",
  generic: "Event date",
};

export const documentTypeLabelMap: Record<UploadDocumentType, string> = {
  encounter: "Encounter",
  therapy_note: "Therapy note",
  imaging_report: "Imaging report",
  surgery_report: "Surgery report",
  intervention_report: "Intervention report",
  legal_summary: "Legal summary",
  workstatus: "Work status",
  incident_report: "Incident report",
  generic: "Record",
};

export const resolveDocumentTypeShortcut = (
  key: string,
  currentType: UploadDocumentType | "",
): UploadDocumentType | null => {
  switch (key.toLowerCase()) {
    case "e":
      return "encounter";
    case "t":
      return "therapy_note";
    case "i": {
      const iTypes: UploadDocumentType[] = [
        "imaging_report",
        "intervention_report",
        "incident_report",
      ];
      const currentIdx = iTypes.indexOf(currentType as UploadDocumentType);
      return iTypes[(currentIdx + 1) % iTypes.length];
    }
    case "s":
      return "surgery_report";
    case "l":
      return "legal_summary";
    case "w":
      return "workstatus";
    case "o":
    case "g":
      return "generic";
    default:
      return null;
  }
};

export const metadataIsComplete = (
  documentType: UploadDocumentType | "",
  fields: UploadFormFields,
): boolean => {
  switch (documentType) {
    case "encounter":
    case "therapy_note":
    case "surgery_report":
    case "intervention_report":
      return Boolean(fields.providerId);
    case "imaging_report":
      return Boolean(fields.modality.trim() && fields.region.trim());
    case "legal_summary":
      return Boolean(fields.author.trim() || fields.lawFirm.trim());
    case "workstatus":
    case "incident_report":
    case "generic":
      return true;
    default:
      return false;
  }
};

export const buildCompleteUploadPayload = ({
  caseId,
  objectKey,
  name,
  eventDate,
  documentType,
  fields,
}: {
  caseId: number;
  objectKey: string;
  name: string;
  eventDate: string;
  documentType: UploadDocumentType;
  fields: UploadFormFields;
}): CompleteRecordUploadInput => {
  const common = { caseId, objectKey, name, eventDate };

  switch (documentType) {
    case "encounter":
      return {
        ...common,
        documentType,
        providerId: fields.providerId,
        metadata: {},
      };
    case "therapy_note":
      return {
        ...common,
        documentType,
        providerId: fields.providerId,
        metadata: {},
      };
    case "imaging_report":
      return {
        ...common,
        documentType,
        metadata: {
          modality: fields.modality.trim(),
          region: fields.region.trim(),
        },
      };
    case "surgery_report":
      return {
        ...common,
        documentType,
        providerId: fields.providerId,
        metadata: {},
      };
    case "intervention_report":
      return {
        ...common,
        documentType,
        providerId: fields.providerId,
        metadata: {},
      };
    case "legal_summary":
      return {
        ...common,
        documentType,
        metadata: {
          ...(fields.author.trim() ? { author: fields.author.trim() } : {}),
          ...(fields.lawFirm.trim() ? { lawFirm: fields.lawFirm.trim() } : {}),
        },
      };
    case "workstatus":
    case "incident_report":
    case "generic":
      return { ...common, documentType, metadata: {} };
  }
};

export type PacketPageStatus = "unassigned" | "uploaded" | "skipped";

export const clampPage = (page: number, pageCount: number): number => {
  if (pageCount <= 0) return 1;
  return Math.max(1, Math.min(pageCount, Math.trunc(page)));
};

export const buildContiguousRange = (
  start: number,
  end: number,
  pageCount: number,
): number[] => {
  if (pageCount <= 0) return [];
  const a = clampPage(start, pageCount);
  const b = clampPage(end, pageCount);
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const result: number[] = [];
  for (let page = lo; page <= hi; page += 1) {
    result.push(page);
  }
  return result;
};

export const togglePageInSelection = (
  selectedPages: number[],
  page: number,
  pageCount: number,
): number[] => {
  const clamped = clampPage(page, pageCount);
  const set = new Set(selectedPages);
  if (set.has(clamped)) {
    // Keep at least one page selected so the form always references a valid slice.
    if (set.size > 1) {
      set.delete(clamped);
    }
  } else {
    set.add(clamped);
  }
  return Array.from(set).sort((a, b) => a - b);
};

export const isContiguousSelection = (pages: number[]): boolean => {
  if (pages.length <= 1) return true;
  for (let i = 1; i < pages.length; i += 1) {
    if (pages[i] !== pages[i - 1] + 1) {
      return false;
    }
  }
  return true;
};

export const formatPageSelectionLabel = (pages: number[]): string => {
  if (pages.length === 0) return "No pages";
  const sorted = [...pages].sort((a, b) => a - b);
  const runs: Array<[number, number]> = [];
  let runStart = sorted[0];
  let runEnd = sorted[0];

  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] === runEnd + 1) {
      runEnd = sorted[i];
    } else {
      runs.push([runStart, runEnd]);
      runStart = sorted[i];
      runEnd = sorted[i];
    }
  }
  runs.push([runStart, runEnd]);

  const prefix = sorted.length === 1 ? "p." : "pp.";
  const formattedRuns = runs.map(([lo, hi]) =>
    lo === hi ? `${lo}` : `${lo}–${hi}`,
  );
  return `${prefix} ${formattedRuns.join(", ")}`;
};

export const findNextUnhandledPage = (
  statuses: Record<number, PacketPageStatus>,
  afterPage: number,
  pageCount: number,
): number | null => {
  for (let p = afterPage + 1; p <= pageCount; p += 1) {
    if ((statuses[p] ?? "unassigned") === "unassigned") {
      return p;
    }
  }
  for (let p = 1; p <= Math.min(afterPage, pageCount); p += 1) {
    if ((statuses[p] ?? "unassigned") === "unassigned") {
      return p;
    }
  }
  return null;
};

const slugifySegment = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

const buildMetadataSlugSegments = ({
  documentType,
  eventDate,
  fields,
  providers,
}: {
  documentType: UploadDocumentType | "";
  eventDate: string;
  fields: UploadFormFields;
  providers: CaseProviderDto[];
}): string[] => {
  const segments: string[] = [];
  if (eventDate.trim()) {
    segments.push(slugifySegment(eventDate));
  }
  if (documentType) {
    segments.push(slugifySegment(documentTypeLabelMap[documentType]));
  }
  if (
    documentType === "encounter" ||
    documentType === "therapy_note" ||
    documentType === "surgery_report" ||
    documentType === "intervention_report"
  ) {
    const provider = providers.find((item) => item.id === fields.providerId);
    if (provider?.name) {
      segments.push(slugifySegment(provider.name));
    }
  } else if (documentType === "imaging_report") {
    const study = slugifySegment(`${fields.modality} ${fields.region}`);
    if (study) {
      segments.push(study);
    }
  } else if (documentType === "legal_summary") {
    const source = slugifySegment(fields.author || fields.lawFirm);
    if (source) {
      segments.push(source);
    }
  }
  return segments.filter(Boolean);
};

export const buildAutoRecordName = ({
  documentType,
  eventDate,
  fields,
  providers,
  pages,
}: {
  documentType: UploadDocumentType | "";
  eventDate: string;
  fields: UploadFormFields;
  providers: CaseProviderDto[];
  pages: number[];
}): string => {
  const segments = buildMetadataSlugSegments({
    documentType,
    eventDate,
    fields,
    providers,
  });

  if (segments.length > 0) {
    return segments.join("_");
  }

  if (pages.length > 0) {
    const lo = Math.min(...pages);
    const hi = Math.max(...pages);
    return lo === hi ? `packet_p${lo}` : `packet_p${lo}-${hi}`;
  }

  return "untitled_record";
};

export const buildSliceFileName = ({
  documentType,
  eventDate,
  fields,
  providers,
  pages,
}: {
  documentType: UploadDocumentType | "";
  eventDate: string;
  fields: UploadFormFields;
  providers: CaseProviderDto[];
  pages: number[];
}): string => {
  const segments = buildMetadataSlugSegments({
    documentType,
    eventDate,
    fields,
    providers,
  });

  if (pages.length > 0) {
    const lo = Math.min(...pages);
    const hi = Math.max(...pages);
    segments.push(lo === hi ? `p${lo}` : `p${lo}-${hi}`);
  }

  const base = segments.filter(Boolean).join("_") || "record";
  return `${base}.pdf`;
};
