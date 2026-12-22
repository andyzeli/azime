import { z } from "zod";

export const providerSummaryProviderSchema = z.enum(["gemini", "openai", "claude"]);

export const providerSummaryResponseSchema = z.object({
  // specialty: z
  //   .string()
  //   .describe(
  //     "Medical specialty or provider type, such as Orthopedic Spine Surgery, Physical Therapy, or Primary Care.",
  //   ),
  dateRange: z
    .string()
    .describe(
      "The span of dates represented in this provider's records, using the most precise dates supported by the input.",
    ),
  providerSummary: z
    .string()
    .describe(
      "A concise, factual clinical summary of this provider's records, including key findings, diagnoses, treatment, response, and final documented disposition.",
    ),
  keyRecordIds: z
    .array(z.number().int().positive())
    .describe(
      "When this provider has more than 8 conservative-care records (chiropractic, physical therapy, or occupational therapy), list 3 to 6 exact recordId integers from the input representing the key clinical milestones (initial evaluation/earliest visit, periodic re-exams or comparison tables, visits with meaningful changes or new/intervening incidents, and the most recent or discharge note). Otherwise return an empty array.",
    ),
});

export const storedProviderSummaryItemSchema =
  providerSummaryResponseSchema.extend({
    providerId: z.string().optional(),
    providerName: z.string().min(1),
    // Backwards-compatible default for summaries persisted before keyRecordIds existed.
    keyRecordIds: z.array(z.number().int().positive()).default([]),
    // SHA-256 fingerprint of this provider's input records so retries after
    // downstream failures (e.g. 429s in Pass 2A) can reuse unchanged summaries.
    sourceHash: z.string().min(1).optional(),
  });

export const storedProviderSummariesSchema = z.object({
  schemaVersion: z.literal("v1"),
  providerSummaries: z.array(storedProviderSummaryItemSchema),
});

export type ProviderSummaryProvider = z.infer<
  typeof providerSummaryProviderSchema
>;
export type ProviderSummary = z.infer<typeof storedProviderSummaryItemSchema>;
export type StoredProviderSummaries = z.infer<
  typeof storedProviderSummariesSchema
>;

export const providerSummariesResponseSchema = z.object({
  caseId: z.number().int(),
  summary: storedProviderSummariesSchema,
});

export type ProviderSummariesResponse = z.infer<
  typeof providerSummariesResponseSchema
>;
