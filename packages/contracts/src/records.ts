import { z } from "zod";
import type { ProviderDiscipline } from "./providers.js";

export const documentTypeSchema = z.enum([
  "encounter",
  "therapy_note",
  "imaging_report",
  "surgery_report",
  "intervention_report",
  "generic", //other
  "incident_report",
  "job_description",
  "workstatus",
  "legal_summary",
]);

const requiredText = z.string().trim().min(1);
const optionalText = z.string().trim().min(1).optional();

export const encounterMetadataSchema = z.object({}).strict();

export const therapyNoteMetadataSchema = z.object({}).strict();

export const imagingReportMetadataSchema = z
  .object({
    modality: requiredText,
    region: requiredText,
  })
  .strict();

export const surgeryReportMetadataSchema = z.object({}).strict();

export const interventionReportMetadataSchema = z.object({}).strict();

export const legalSummaryMetadataSchema = z
  .object({
    author: optionalText,
    lawFirm: optionalText,
  })
  .strict()
  .refine((metadata) => metadata.author || metadata.lawFirm, {
    message: "Author or law firm is required",
  });

export const emptyDocumentMetadataSchema = z.object({}).strict();

const uploadBaseShape = {
  caseId: z.number().int().positive(),
  objectKey: requiredText,
  name: requiredText,
  eventDate: z.string(),
};

export const completeRecordUploadSchema = z.discriminatedUnion("documentType", [
  z
    .object({
      ...uploadBaseShape,
      documentType: z.literal("encounter"),
      providerId: z.string().uuid(),
      metadata: encounterMetadataSchema,
    })
    .strict(),
  z
    .object({
      ...uploadBaseShape,
      documentType: z.literal("therapy_note"),
      providerId: z.string().uuid(),
      metadata: therapyNoteMetadataSchema,
    })
    .strict(),
  z
    .object({
      ...uploadBaseShape,
      documentType: z.literal("imaging_report"),
      metadata: imagingReportMetadataSchema,
    })
    .strict(),
  z
    .object({
      ...uploadBaseShape,
      documentType: z.literal("surgery_report"),
      providerId: z.string().uuid(),
      metadata: surgeryReportMetadataSchema,
    })
    .strict(),
  z
    .object({
      ...uploadBaseShape,
      documentType: z.literal("intervention_report"),
      providerId: z.string().uuid(),
      metadata: interventionReportMetadataSchema,
    })
    .strict(),
  z
    .object({
      ...uploadBaseShape,
      documentType: z.literal("legal_summary"),
      metadata: legalSummaryMetadataSchema,
    })
    .strict(),
  z
    .object({
      ...uploadBaseShape,
      documentType: z.literal("workstatus"),
      metadata: emptyDocumentMetadataSchema,
    })
    .strict(),
  z
    .object({
      ...uploadBaseShape,
      documentType: z.literal("incident_report"),
      metadata: emptyDocumentMetadataSchema,
    })
    .strict(),
  z
    .object({
      ...uploadBaseShape,
      documentType: z.literal("generic"),
      metadata: emptyDocumentMetadataSchema,
    })
    .strict(),
]);

export type DocumentType = z.infer<typeof documentTypeSchema>;

export const extractionModelOptions = [
  {
    id: "gemini-3.8-flash:high",
    label: "3.8 Flash (High)",
    model: "gemini-3.8-flash",
    thinkingLevel: "high",
  },
  {
    id: "gemini-3.8-flash:low",
    label: "3.8 Flash (Low)",
    model: "gemini-3.8-flash",
    thinkingLevel: "low",
  },
  {
    id: "gemini-helium:high",
    label: "Helium (High)",
    model: "gemini-helium",
    thinkingLevel: "high",
  },
  {
    id: "gemini-helium:low",
    label: "Helium (Low)",
    model: "gemini-helium",
    thinkingLevel: "low",
  },
  {
    id: "gemini-4-neon:high",
    label: "4 Neon (High)",
    model: "gemini-4-neon",
    thinkingLevel: "high",
  },
  {
    id: "gemini-4-neon:low",
    label: "4 Neon (Low)",
    model: "gemini-4-neon",
    thinkingLevel: "low",
  },
  {
    id: "gemini-4-hydrogen:high",
    label: "4 Hydrogen (High)",
    model: "gemini-4-hydrogen",
    thinkingLevel: "high",
  },
  {
    id: "gemini-4-carbon:high",
    label: "4 Carbon (High)",
    model: "gemini-4-carbon",
    thinkingLevel: "high",
  },
  {
    id: "gemini-4-argon:high",
    label: "4 Argon (High)",
    model: "gemini-4-argon",
    thinkingLevel: "high",
  },
] as const;

const extractionModelPresetIds = extractionModelOptions.map(
  ({ id }) => id,
) as [
  (typeof extractionModelOptions)[number]["id"],
  ...(typeof extractionModelOptions)[number]["id"][],
];

export const extractionModelPresetSchema = z.enum(extractionModelPresetIds);
export type ExtractionModelPreset = z.infer<typeof extractionModelPresetSchema>;
export type ExtractionModelOption = (typeof extractionModelOptions)[number];

const extractionModelOptionById = new Map<
  ExtractionModelPreset,
  ExtractionModelOption
>(extractionModelOptions.map((option) => [option.id, option]));

export const getExtractionModelOption = (
  preset: ExtractionModelPreset,
): ExtractionModelOption => {
  const option = extractionModelOptionById.get(preset);
  if (!option) {
    throw new Error(`Unknown extraction model preset: ${preset}`);
  }
  return option;
};

export const extractionTierSchema = z.enum(["standard", "fast"]);
export type ExtractionTier = z.infer<typeof extractionTierSchema>;

export const summarizeRecordRequestSchema = z
  .object({
    preset: extractionModelPresetSchema.optional(),
    tier: extractionTierSchema.optional(),
  })
  .strict();
export type SummarizeRecordRequest = z.infer<
  typeof summarizeRecordRequestSchema
>;

// High-volume repetitive conservative-care records default to 3.8 Flash (Low);
// all other records default to 3.8 Flash (High), and staff can pick any Gemini preset per record.
export const defaultExtractionModelPreset = (record: {
  documentType: DocumentType;
  provider?: { discipline: ProviderDiscipline } | null;
}): ExtractionModelPreset =>
  record.provider?.discipline === "chiropractic" ||
  record.documentType === "therapy_note"
    ? "gemini-3.8-flash:low"
    : "gemini-3.8-flash:high";

export const defaultExtractionTier = (record: {
  documentType: DocumentType;
  provider?: { discipline: ProviderDiscipline } | null;
}): ExtractionTier =>
  record.provider?.discipline === "chiropractic" ||
  record.documentType === "therapy_note"
    ? "fast"
    : "standard";

export type RecordDocumentMetadata =
  | z.infer<typeof encounterMetadataSchema>
  | z.infer<typeof therapyNoteMetadataSchema>
  | z.infer<typeof imagingReportMetadataSchema>
  | z.infer<typeof surgeryReportMetadataSchema>
  | z.infer<typeof interventionReportMetadataSchema>
  | z.infer<typeof legalSummaryMetadataSchema>
  | z.infer<typeof emptyDocumentMetadataSchema>;

export type CompleteRecordUploadInput = z.infer<
  typeof completeRecordUploadSchema
>;

// A record row as returned by GET /records.
export type CaseRecordDto = {
  id: number;
  caseId: number | null;
  url: string | null;
  summary: unknown;
  summaryStatus: string;
  name: string | null;
  providerId: string | null;
  documentType: DocumentType;
  eventDate: string | null;
  metadata: RecordDocumentMetadata | null;
};
