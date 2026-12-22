import { eq } from "drizzle-orm";
import {
  storedProviderSummariesSchema,
  type ProviderSummariesResponse,
  type StoredProviderSummaries,
} from "@azime/contracts";
import { db } from "../db/index.js";
import { CaseProviderSummaries } from "../db/schema.js";

export const getStoredProviderSummaries = async (
  caseId: number,
): Promise<ProviderSummariesResponse | null> => {
  const storedSummary = await db.query.CaseProviderSummaries.findFirst({
    where: eq(CaseProviderSummaries.caseId, caseId),
  });

  if (!storedSummary) {
    return null;
  }

  return {
    ...storedSummary,
    summary: storedProviderSummariesSchema.parse(storedSummary.summary),
  };
};

export const upsertStoredProviderSummaries = async (
  caseId: number,
  summary: StoredProviderSummaries,
): Promise<void> => {
  const validated = storedProviderSummariesSchema.parse(summary);

  await db
    .insert(CaseProviderSummaries)
    .values({ caseId, summary: validated })
    .onConflictDoUpdate({
      target: CaseProviderSummaries.caseId,
      set: { summary: validated },
    });
};
