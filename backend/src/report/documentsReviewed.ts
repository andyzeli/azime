import { asc, eq } from "drizzle-orm";
import {
  recordTags,
  recordTitle,
  safeParseStoredExtraction,
  type RecordWithExtraction,
} from "@azime/contracts";
import { db } from "../db/index.js";
import { CaseProviders, Records } from "../db/schema.js";

// The Documents Reviewed addendum, built from the case's records rather than by the
// drafter: one line per record, oldest first, undated records last.
export async function documentsReviewedMarkdown(caseId: number): Promise<string> {
  const records = await db
    .select({
      id: Records.id,
      documentType: Records.documentType,
      eventDate: Records.eventDate,
      name: Records.name,
      metadata: Records.metadata,
      summary: Records.summary,
      providerName: CaseProviders.name,
      discipline: CaseProviders.discipline,
    })
    .from(Records)
    .leftJoin(CaseProviders, eq(Records.providerId, CaseProviders.id))
    .where(eq(Records.caseId, caseId))
    // Ascending puts null dates last in Postgres.
    .orderBy(asc(Records.eventDate), asc(Records.id));

  const lines = records.map((r) => {
    // Records without a usable extraction are still listed, just without tags.
    const parsed = r.summary ? safeParseStoredExtraction(r.documentType, r.summary) : null;
    const tags = recordTags({
      documentType: r.documentType,
      extraction: parsed?.success ? parsed.data : null,
    } as RecordWithExtraction);
    const title = recordTitle(r);
    const document = tags.length ? `${title} (${tags.join("; ")})` : title;
    const source = [r.providerName, document].map((v) => markdownText(v ?? "")).filter(Boolean).join(", ");
    return `${formatDate(r.eventDate)}: ${source}`;
  });
  return ["## Addendum: Documents Reviewed", "", ...lines.map((l) => `- ${l}`)].join("\n");
}

// "2025-02-26" → "2/26/2025", matching how dates are written in the report.
const formatDate = (date: string | null) => {
  if (!date) return "Undated";
  const [y, m, d] = date.split("-");
  return `${Number(m)}/${Number(d)}/${y}`;
};

// Typed or extracted text as one line of literal Markdown, so a record's name can't
// add a heading or link to the report.
export const markdownText = (text: string) =>
  text.replace(/\s+/g, " ").trim().replace(/[\\`*_[\]<>#|]/g, "\\$&");
