import { eq } from "drizzle-orm";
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
      injuryType: PatientCase.injuryType,
      dateOfInjury: PatientCase.dateOfInjury,
    })
    .from(PatientCase)
    .where(eq(PatientCase.id, caseId));
  const name =
    markdownText([patient?.first, patient?.last].filter(Boolean).join(" ")) || "The examinee";
  const injury = !patient?.dateOfInjury
    ? "a work injury"
    : patient.injuryType === "cumulative"
      ? `a cumulative trauma injury with a date of injury of ${longDate(patient.dateOfInjury)}`
      : `a work injury on ${longDate(patient.dateOfInjury)}`;
  return [
    "To whom it may concern:",
    `${name} was seen today, ${longDate(examinationDate)}, for an Independent Medical Examination regarding ${injury}.`,
  ].join("\n\n");
}

// "2025-02-26" → "February 26, 2025"
const longDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
