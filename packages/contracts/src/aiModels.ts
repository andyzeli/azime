import { z } from "zod";
import { extractionModelPresetSchema } from "./records.js";

export const aiModelProviderSchema = z.enum(["gemini", "openai", "claude"]);
export type AiModelProvider = z.infer<typeof aiModelProviderSchema>;

export const aiModelPresetOptions = [
  // Claude
  {
    id: "claude-opus-5-5:xhigh",
    label: "Claude Opus 5.5 (xhigh)",
    provider: "claude",
    model: "claude-opus-5-5",
    effort: "xhigh",
  },
  {
    id: "claude-opus-5-5:high",
    label: "Claude Opus 5.5 (high)",
    provider: "claude",
    model: "claude-opus-5-5",
    effort: "high",
  },
  {
    id: "claude-sonnet-5-5:high",
    label: "Claude Sonnet 5.5 (high)",
    provider: "claude",
    model: "claude-sonnet-5-5",
    effort: "high",
  },
  // OpenAI
  {
    id: "gpt-6-astra:xhigh",
    label: "GPT-6 Astra (xhigh)",
    provider: "openai",
    model: "gpt-6-astra",
    effort: "xhigh",
  },
  {
    id: "gpt-6-astra:high",
    label: "GPT-6 Astra (high)",
    provider: "openai",
    model: "gpt-6-astra",
    effort: "high",
  },
  {
    id: "gpt-6.1-sol:high",
    label: "GPT-6.1 Sol (high)",
    provider: "openai",
    model: "gpt-6.1-sol",
    effort: "high",
  },
  // Gemini
  {
    id: "gemini-3.8-flash:high",
    label: "Gemini 3.8 Flash (High)",
    provider: "gemini",
    model: "gemini-3.8-flash",
    thinkingLevel: "high",
  },
  {
    id: "gemini-3.8-flash:low",
    label: "Gemini 3.8 Flash (Low)",
    provider: "gemini",
    model: "gemini-3.8-flash",
    thinkingLevel: "low",
  },
  {
    id: "gemini-helium:high",
    label: "Gemini Helium (High)",
    provider: "gemini",
    model: "gemini-helium",
    thinkingLevel: "high",
  },
  {
    id: "gemini-helium:low",
    label: "Gemini Helium (Low)",
    provider: "gemini",
    model: "gemini-helium",
    thinkingLevel: "low",
  },
  {
    id: "gemini-4-neon:high",
    label: "Gemini 4 Neon (High)",
    provider: "gemini",
    model: "gemini-4-neon",
    thinkingLevel: "high",
  },
  {
    id: "gemini-4-neon:low",
    label: "Gemini 4 Neon (Low)",
    provider: "gemini",
    model: "gemini-4-neon",
    thinkingLevel: "low",
  },
  {
    id: "gemini-4-hydrogen:high",
    label: "Gemini 4 Hydrogen (High)",
    provider: "gemini",
    model: "gemini-4-hydrogen",
    thinkingLevel: "high",
  },
  {
    id: "gemini-4-carbon:high",
    label: "Gemini 4 Carbon (High)",
    provider: "gemini",
    model: "gemini-4-carbon",
    thinkingLevel: "high",
  },
] as const;

const aiModelPresetIds = aiModelPresetOptions.map(({ id }) => id) as [
  (typeof aiModelPresetOptions)[number]["id"],
  ...(typeof aiModelPresetOptions)[number]["id"][],
];

export const aiModelPresetSchema = z.enum(aiModelPresetIds);
export type AiModelPreset = z.infer<typeof aiModelPresetSchema>;
export type AiModelPresetOption = (typeof aiModelPresetOptions)[number];

const aiModelPresetOptionById = new Map<AiModelPreset, AiModelPresetOption>(
  aiModelPresetOptions.map((option) => [option.id, option]),
);

export const getAiModelPresetOption = (
  preset: AiModelPreset,
): AiModelPresetOption => {
  const option = aiModelPresetOptionById.get(preset);
  if (!option) {
    throw new Error(`Unknown AI model preset: ${preset}`);
  }
  return option;
};

export const aiDownstreamPassCatalog = [
  {
    key: "providerSummary",
    label: "Pass 2B · Provider summaries",
    hint: "Per-provider clinical summaries and conservative-care milestone rollups.",
  },
  {
    key: "caseSummary",
    label: "Pass 2A · Case summary",
    hint: "Cross-record clinical narrative and status timeline.",
  },
  {
    key: "preExamAnalysis",
    label: "Pass 3A · Pre-exam analysis & delta",
    hint: "Maps treatment episodes to care standards and evaluates exhaustion.",
  },
  {
    key: "refinedAnalysis",
    label: "Pass 3B · Refined analysis",
    hint: "Applies physician steering to produce the refined regional analysis.",
  },
  {
    key: "postExamAnalysis",
    label: "Post-exam & record review analysis",
    hint: "Synthesizes exam findings or record-review opinions.",
  },
  {
    key: "reportDraft",
    label: "Pass 4 · Report draft",
    hint: "Drafts the full IME or record-review report.",
  },
] as const;

export type AiDownstreamPassKey =
  (typeof aiDownstreamPassCatalog)[number]["key"];

export const aiModelSettingsSchema = z
  .object({
    extractionStandard: extractionModelPresetSchema.nullable().default(null),
    extractionFast: extractionModelPresetSchema.nullable().default(null),
    providerSummary: aiModelPresetSchema.nullable().default(null),
    caseSummary: aiModelPresetSchema.nullable().default(null),
    preExamAnalysis: aiModelPresetSchema.nullable().default(null),
    refinedAnalysis: aiModelPresetSchema.nullable().default(null),
    postExamAnalysis: aiModelPresetSchema.nullable().default(null),
    reportDraft: aiModelPresetSchema.nullable().default(null),
  })
  .strict();

export type AiModelSettings = z.infer<typeof aiModelSettingsSchema>;

export const emptyAiModelSettings = (): AiModelSettings => ({
  extractionStandard: null,
  extractionFast: null,
  providerSummary: null,
  caseSummary: null,
  preExamAnalysis: null,
  refinedAnalysis: null,
  postExamAnalysis: null,
  reportDraft: null,
});

export const aiModelSettingsResponseSchema = z.object({
  settings: aiModelSettingsSchema,
  configuredProviders: z.object({
    gemini: z.boolean(),
    openai: z.boolean(),
    claude: z.boolean(),
  }),
  envDefaults: z.object({
    extractionStandard: z.string(),
    extractionFast: z.string(),
    providerSummary: z.string(),
    caseSummary: z.string(),
    preExamAnalysis: z.string(),
    refinedAnalysis: z.string(),
    postExamAnalysis: z.string(),
    reportDraft: z.string(),
  }),
});

export type AiModelSettingsResponse = z.infer<
  typeof aiModelSettingsResponseSchema
>;
