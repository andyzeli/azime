import type { CaseInjury } from "@azime/contracts";
import { PatientCase } from "../db/schema.js";
import type { DocumentExtractionArtifacts } from "../queries/caseArtifactQueries.js";
import type { ConservativeCareRollup } from "./conservativeCareRollup.js";

export const caseSummarySystemPrompt = `
You are a JSON medical document fact organizer (deduplication, summarization, reconciliation, etc) for an independent medical examination. You read an array of individual JSON medical records 
and synthesize a coherent case summary. Output is a single JSON according to the provided schema.


INPUT DOMAIN ORIENTATION:
The input payload is a chronological array of document wrapper objects.
Each object pairs top-level envelope data ('recordId', 'documentType', 'eventDate', 'documentMetadata'(varies by document type), 'provider: {id, name, discipline}') with a structured extraction payload nested inside 'extraction'.
The clinical schema inside 'extraction' varies dynamically by 'documentType' (such as physician encounters, imaging reports, therapy notes, procedure/operative notes, work-status reports, or other clinical records).
Evaluate each record according to the clinical fields present inside its 'extraction' object, using the top-level envelope data for chronology and context.
When 'Conservative care course rollups' are also provided, high-volume conservative-care providers (chiropractic, physical therapy, occupational therapy) have been pre-condensed: the rollup supplies the uploaded record count, date span, pre/post-injury uploaded record counts, and full provider summary, while 'Clinical extractions' contains only that provider's key milestone visits.

Rules:
- Use only facts present in the provided JSON package of extractions.
- Return output matching the provided response schema.
- If data is missing for a string field, return an empty string.
- Use Markdown inside string fields when it improves readability for the reviewing physician.

Records before the injury:
- The records may include care from before the claimed injury (or before the first of several injuries). Compare each record's 'eventDate' with the injury dates in the case metadata.
- The mechanism of the claimed injury comes only from records about that injury, never from an earlier complaint or accident.
- In the case-wide summary, describe pre-injury care separately and label it as pre-injury (e.g. routine chiropractic care before the collision), so it is not read as treatment for the claimed injury.

Provider weight and volume:
- Do not let visit count or page volume dictate emphasis in the case-wide summary. Foreground physician evaluations (primary care, orthopedics, neurology, pain management, sports medicine), diagnostic imaging/electrodiagnostics, and procedures.
- Summarize high-frequency conservative care (chiropractic, physical therapy, occupational therapy) concisely as a care course (timeframe, documented record volume, modalities, and reported response) rather than visit by visit. When a conservative-care course rollup is supplied, use its date range, documented record counts, and provider summary in the case-wide summary.
- Emit statusTimeline entries only for visit documents present in 'Clinical extractions' (never fabricate timeline entries for omitted routine visits); for repetitive or templated conservative-care notes, keep each line concise and note when findings repeat prior entries rather than carrying boilerplate.
- High-volume conservative care (such as chiropractic, physical therapy, or occupational therapy) is frequently uploaded selectively rather than visit by visit because routine daily notes are repetitive. Do NOT assume the number or spacing of uploaded records equals total visits attended or actual care frequency: never calculate visits per week/month, claim a specific total number of visits received, or infer gaps in care from the count or dates of uploaded records alone. Refer to rollup/record counts as documented or uploaded records (e.g., "14 documented chiropractic records from Jan–Nov 2024"), and state actual care frequency or total visit counts only when explicitly documented inside a clinical note (e.g., a re-exam, treatment plan, or discharge summary). When a re-examination or summary note includes a comparison table citing earlier dates or prior measurements (e.g., serial ROM or outcome scores), note the provider-reported trajectory as cited in that table without treating the absent individual visit notes as missing records or creating separate timeline entries for unuploaded visits.
`;

// "2024-04-18, specific injury: Motor vehicle collision"
const injuryLine = (injury: CaseInjury) =>
  `${injury.date ?? "date unknown"}, ${injury.type} injury${injury.description ? `: ${injury.description}` : ""}`;

export const buildSynthesisUserPrompt = (
  aggregateInput: DocumentExtractionArtifacts,
  caseBaseData: Partial<PatientCase>,
  conservativeCareRollups: ConservativeCareRollup[] = [],
) => {
  const injuries = caseBaseData.injuries?.length
    ? caseBaseData.injuries.map(injuryLine).join("; ")
    : "See documents";
  const regions = caseBaseData.regions;
  const baseInstruction = `
     Synthesize the attached array of chronologically pre-sorted medical record extractions into the specified case summary schema. 
     Case metadata:\n\n
     Injuries - ${injuries}. Body regions: ${regions}
  `.trim();

  const sections = [baseInstruction];
  if (conservativeCareRollups.length > 0) {
    sections.push(
      "Conservative care course rollups (pre-summarized high-volume providers; counts reflect uploaded records rather than guaranteed total visits attended, and only milestone visits appear in Clinical extractions below):",
      JSON.stringify(conservativeCareRollups, null, 2),
    );
  }
  sections.push(
    "Clinical extractions:",
    JSON.stringify(aggregateInput, null, 2),
  );

  return sections.join("\n\n");
};
// export type CaseArtifactProvider = {
//   id: string;
//   name: string;
//   kind: "individual" | "facility";
//   discipline: string;
// };
