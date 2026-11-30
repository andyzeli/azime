import { eq } from "drizzle-orm";
import type { ReportInput } from "@azime/contracts";
import { db } from "../db/index.js";
import { PatientCase } from "../db/schema.js";

// The report's opening, written from the case facts rather than by the drafter.
export async function reportIntroMarkdown(
  caseId: number,
  intro: ReportInput["intro"],
): Promise<string> {
  const [patient] = await db
    .select({ first: PatientCase.patientName, last: PatientCase.patientLastName })
    .from(PatientCase)
    .where(eq(PatientCase.id, caseId));
  const name = [patient?.first, patient?.last].filter(Boolean).join(" ") || "The examinee";
  const injury = !intro.dateOfInjury
    ? "a work injury"
    : intro.injuryType === "cumulative"
      ? `a cumulative trauma injury with a date of injury of ${longDate(intro.dateOfInjury)}`
      : `a work injury on ${longDate(intro.dateOfInjury)}`;
  return [
    "To whom it may concern:",
    `${name} was seen today, ${longDate(intro.examinationDate)}, for an Independent Medical Examination regarding ${injury}.`,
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
