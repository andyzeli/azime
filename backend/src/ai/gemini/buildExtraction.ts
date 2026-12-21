import type { DocumentType, ProviderDiscipline } from "@azime/contracts";
import type { DiagnosisExtractionContext } from "./registry.js";

type ExtractionMetadata = {
  documentType: DocumentType;
  date: string | null;
  documentMetadata: Record<string, unknown> | null;
  source?: string | null;
  providerDiscipline?: ProviderDiscipline | null;
  diagnosisContext?: DiagnosisExtractionContext;
  caseRegions?: string[];
};

const chiropracticGuidance = `\n\nChiropractic record guidance:
- Chiropractic records are often lengthy, templated, and repetitive. Compress copied-forward boilerplate and repetitive segmental-dysfunction/subluxation grids instead of transcribing them verbatim.
- Prioritize high-signal clinical facts: treatments/modalities performed, stated visit frequency or cumulative visit count, meaningful changes in patient-reported symptoms or function, references to pre-injury care, and any new or intervening incidents.
- If the note includes a longitudinal re-examination or comparison table (such as serial ROM measurements or outcome scores referencing earlier visit dates), concisely summarize the documented measurements and cited prior dates as the provider-reported trajectory, and note that those prior values are cited from a comparison table in this note.`;

export function buildExtractionPrompt(metadata: ExtractionMetadata): string {
  const regionInstructions = metadata.caseRegions
    ? `\n\nAllowed case regions: ${JSON.stringify(metadata.caseRegions)}. Map only anatomical sites explicitly documented as treated or addressed by therapy. Use "other_body_part" for a known site outside these regions and "unclear" when the region cannot be determined. Do not force an out-of-scope site into a case region.`
    : "";
  const diagnosisInstructions = metadata.diagnosisContext
    ? `\n\nCanonical diagnosis taxonomy for this case's regions:\n${JSON.stringify(
        metadata.diagnosisContext.canonicalDiagnoses,
        null,
        2,
      )}\n\nFor every explicitly documented diagnosis, preserve its stated name and ICD code, then select the single best canonicalDx from the allowed schema values: the taxonomy entry's regionId and id joined by a dot. Use the label and definition to choose; never return the label itself. Use "unresolved" when none of the supplied canonical diagnoses applies. Do not infer an unstated diagnosis or force an unrelated mapping.`
    : "";
  const disciplineInstructions =
    metadata.providerDiscipline === "chiropractic" ? chiropracticGuidance : "";

  return `Attached is a document of type ${metadata.documentType}.\n\n
  Extract the relevant information from the document and return it in JSON format according to the schema for ${metadata.documentType}.\n\n
  Human-supplied metadata:\n\n
  date: ${metadata.date ?? "N/A"}\n
  ${JSON.stringify(metadata.documentMetadata ?? {}, null, 2)}\n\n
  Use this metadata to orient the extraction, but verify clinical facts from
  the attached document itself.${disciplineInstructions}${regionInstructions}${diagnosisInstructions}
  `;
}
