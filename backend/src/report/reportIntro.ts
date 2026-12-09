import { eq } from "drizzle-orm";
import type { CaseInjury } from "@azime/contracts";
import { db } from "../db/index.js";
import { PatientCase } from "../db/schema.js";
import { markdownText } from "./documentsReviewed.js";

// The report's opening, written from the case facts rather than by the drafter.
export async function reportIntroMarkdown(
  caseId: number,
  examinationDate: string,
): Promise<string> {
  // Injury facts come from the case, as in the PDF header, not the analysis snapshot.
  const [patient] = await db
    .select({
      first: PatientCase.patientName,
      last: PatientCase.patientLastName,
      caseType: PatientCase.caseType,
      track: PatientCase.track,
      injuries: PatientCase.injuries,
    })
    .from(PatientCase)
    .where(eq(PatientCase.id, caseId));
  const name =
    markdownText([patient?.first, patient?.last].filter(Boolean).join(" ")) || "The examinee";
  const regarding = injuryPhrase(
    patient?.injuries ?? [],
    patient?.caseType === "work_injury" ? "work injury" : "injury",
  );
  return [
    "To whom it may concern:",
    patient?.track === "record_review"
      ? `At your request, I have reviewed the medical records of ${name} regarding ${regarding}.`
      : `${name} was seen today, ${longDate(examinationDate)}, for an Independent Medical Examination regarding ${regarding}.`,
  ].join("\n\n");
}

// "a work injury on February 26, 2025", or for several:
// "injuries on April 18, 2024 (motor vehicle collision) and April 30, 2024 (…)".
function injuryPhrase(injuries: CaseInjury[], noun: string): string {
  const detail = (i: CaseInjury) =>
    [i.type === "cumulative" ? "cumulative trauma" : null, i.description]
      .filter(Boolean)
      .map((d) => markdownText(d!))
      .join(", ");
  if (injuries.length > 1) {
    const each = injuries.map((i) => {
      const d = detail(i);
      return `${i.date ? longDate(i.date) : "an unknown date"}${d ? ` (${d})` : ""}`;
    });
    return `${noun.replace("injury", "injuries")} on ${each.slice(0, -1).join(", ")} and ${each.at(-1)}`;
  }
  const [injury] = injuries;
  if (!injury) return `a ${noun}`;
  const description = injury.description ? ` (${markdownText(injury.description)})` : "";
  if (!injury.date) return `a ${noun}${description}`;
  return injury.type === "cumulative"
    ? `a cumulative trauma injury with a date of injury of ${longDate(injury.date)}${description}`
    : `a ${noun} on ${longDate(injury.date)}${description}`;
}

// "2025-02-26" → "February 26, 2025"
const longDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
