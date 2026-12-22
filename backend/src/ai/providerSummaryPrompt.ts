import type { DocumentExtractionArtifacts } from "../queries/caseArtifactQueries.js";
import { HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD } from "./conservativeCareRollup.js";

export type ProviderSummaryInput = {
  providerId: string;
  providerName: string;
  providerDiscipline: string;
  records: DocumentExtractionArtifacts;
};

export const providerSummarySystemPrompt = `
You organize structured medical-record extractions into a concise factual summary for one provider or facility in an independent medical examination.

Rules:
- Do not make clinical judgments or infer unsupported facts.
- Reconcile duplicate information when appropriate.
- Preserve chronology, diagnoses, treatment, response to treatment, and final documented disposition.
- Distinguish patient-reported symptoms from objective findings.
- For high-frequency conservative care (such as chiropractic, physical therapy, or occupational therapy), summarize repetitive or copied-forward visits concisely as a care course (timeframe, uploaded record volume, modalities, reported response, and meaningful changes) rather than repeating templated visit entries.
- High-frequency conservative-care visits are often uploaded selectively rather than exhaustively because routine daily notes are repetitive. Therefore, the number and spacing of uploaded records do NOT represent total visits received or actual care frequency. Never calculate or infer visit frequency (e.g., visits per week or per month), care gaps, or total visits attended from how many records were uploaded—refer to counts as "documented/uploaded records" (e.g., "14 documented records spanning Jan–Nov 2024"), and state actual visit frequency or total visit count only when explicitly stated in a clinical note (such as a treatment plan, re-evaluation, or discharge summary). When a re-examination or later note contains a comparison table citing earlier visit dates or measurements (e.g., serial ROM or outcome scores), summarize the provider-reported trajectory as cited in that table rather than flagging those earlier dates as missing records.
- For keyRecordIds: if this is a conservative-care provider (Chiropractic, Physical Therapy, or Occupational Therapy) with more than ${HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD} records in the input, return 3 to 6 exact integer recordIds representing the key clinical milestones (initial evaluation or earliest visit, periodic re-examinations or comparison tables, any visit with a meaningful clinical change, flare, return-to-work, or new/intervening incident, and the final or most recent visit). Otherwise return an empty array.
- Use Markdown (headings, lists, etc) inside the summary if it improves readability for the reviewing physician.
`.trim();

export const buildProviderSummaryUserPrompt = (input: ProviderSummaryInput) =>
  [
    `Summarize the records grouped under provider or facility: ${input.providerName}`,
    `Provider discipline: ${input.providerDiscipline}`,
    `Uploaded record count: ${input.records.length}`,
    "Provider records:",
    JSON.stringify(input.records, null, 2),
  ].join("\n\n");
