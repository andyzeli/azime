import OpenAI from "openai";
import { generateWithClaude } from "./claude/client.js";
import { ZodError, z } from "zod";
import { getGeminiClient, getGeminiModelName } from "./gemini/client.js";
import {
  getEffectivePassModelConfig,
  type ResolvedPassModelConfig,
} from "./passModelConfig.js";
import {
  buildProviderSummaryUserPrompt,
  providerSummarySystemPrompt,
  type ProviderSummaryInput,
} from "./providerSummaryPrompt.js";
import {
  HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD,
  isConservativeCareDiscipline,
  sanitizeKeyRecordIds,
} from "./conservativeCareRollup.js";
import {
  providerSummaryResponseSchema,
  storedProviderSummaryItemSchema,
  type ProviderSummary,
} from "@azime/contracts";

type GeneratedResponse = {
  model: string;
  text: string;
};

const MIN_CLINICAL_SUMMARY_LENGTH = 20;
const MIN_CLINICAL_SUMMARY_WORDS = 3;
const DEGENERATE_PLACEHOLDER_PATTERNS = new Set([
  "dummy",
  "placeholder",
  "todo",
  "tbd",
  "n/a",
  "na",
  "none",
  "null",
  "undefined",
  "string",
  "text",
  "summary",
  "test",
  "sample",
  "example",
]);

export const isDegenerateSummaryText = (text: string): boolean => {
  const trimmed = text.trim();
  if (trimmed.length < MIN_CLINICAL_SUMMARY_LENGTH) {
    return true;
  }

  const normalized = trimmed.toLowerCase().replace(/^[^a-z0-9/]+|[^a-z0-9/]+$/g, "");
  if (DEGENERATE_PLACEHOLDER_PATTERNS.has(normalized)) {
    return true;
  }

  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < MIN_CLINICAL_SUMMARY_WORDS) {
    return true;
  }

  return false;
};

const toResponseJsonSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { target: "draft-7" });

const generateWithGemini = async (
  prompt: string,
  input: ProviderSummaryInput,
  modelConfig: ResolvedPassModelConfig,
): Promise<GeneratedResponse> => {
  const model = modelConfig.model ?? getGeminiModelName();
  const thinkingConfig = modelConfig.geminiThinkingConfig;
  const response = await getGeminiClient().models.generateContent({
    model,
    contents: [prompt],
    config: {
      systemInstruction: providerSummarySystemPrompt,
      responseMimeType: "application/json",
      responseJsonSchema: toResponseJsonSchema(providerSummaryResponseSchema),
      thinkingConfig,
    },
  });

  const finishReason = response.candidates?.[0]?.finishReason;
  console.log(
    `Gemini provider summary: provider="${input.providerName}", records=${input.records.length}, model=${model}, thinking=${thinkingConfig?.thinkingLevel ?? "default"}, finishReason=${finishReason ?? "unknown"}, trafficType=${response.usageMetadata?.trafficType ?? "unknown"}, tokens=${response.usageMetadata?.totalTokenCount ?? "unknown"}, chars=${response.text?.length ?? 0}`,
  );

  if (finishReason && finishReason !== "STOP") {
    throw new Error(
      `Gemini provider summary terminated abnormally (finishReason=${finishReason})`,
    );
  }

  if (!response.text) {
    throw new Error("Gemini returned an empty provider summary response");
  }

  return { model, text: response.text };
};

const generateWithOpenAI = async (
  prompt: string,
  modelConfig: ResolvedPassModelConfig,
): Promise<GeneratedResponse> => {
  const model = modelConfig.model;
  const apiKey = process.env.OPENAI_API_KEY;

  if (!model) {
    throw new Error(
      "PROVIDER_SUMMARY_OPENAI_MODEL or CASE_SUMMARY_OPENAI_MODEL is required when PROVIDER_SUMMARY_PROVIDER=openai",
    );
  }

  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY is required when provider summary uses OpenAI",
    );
  }

  const response = await new OpenAI({ apiKey }).responses.create({
    model,
    instructions: providerSummarySystemPrompt,
    input: prompt,
    store: false,
    reasoning: modelConfig.openAIReasoning,
    text: {
      format: {
        type: "json_schema",
        name: "provider_summary",
        strict: true,
        schema: toResponseJsonSchema(providerSummaryResponseSchema),
      },
    },
  });

  if (!response.output_text) {
    throw new Error("OpenAI returned an empty provider summary response");
  }

  return { model, text: response.output_text };
};

export const makeProviderSummary = async (
  input: ProviderSummaryInput,
): Promise<ProviderSummary> => {
  const modelConfig = await getEffectivePassModelConfig("providerSummary");
  const { provider } = modelConfig;
  const prompt = buildProviderSummaryUserPrompt(input);
  const response =
    provider === "claude"
      ? await generateWithClaude({
          envPrefix: "PROVIDER_SUMMARY",
          model: modelConfig.model,
          effort: modelConfig.claudeEffort,
          systemPrompt: providerSummarySystemPrompt,
          prompt,
          schema: providerSummaryResponseSchema,
        })
      : provider === "openai"
        ? await generateWithOpenAI(prompt, modelConfig)
        : await generateWithGemini(prompt, input, modelConfig);

  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(response.text);
  } catch {
    throw new Error(`${provider} returned invalid provider summary JSON`);
  }

  try {
    const payload = providerSummaryResponseSchema.parse(parsedJson);
    if (isDegenerateSummaryText(payload.providerSummary)) {
      const preview = payload.providerSummary.trim().slice(0, 40);
      console.error(
        `${provider} (${response.model}) returned degenerate provider summary for "${input.providerName}": ${JSON.stringify(preview)}`,
      );
      throw new Error(
        `${provider} (${response.model}) returned a degenerate provider summary (${JSON.stringify(preview)})`,
      );
    }

    const isHighVolumeConservativeCare =
      isConservativeCareDiscipline(input.providerDiscipline) &&
      input.records.length > HIGH_VOLUME_CONSERVATIVE_CARE_THRESHOLD;
    const keyRecordIds = isHighVolumeConservativeCare
      ? sanitizeKeyRecordIds(input.records, payload.keyRecordIds)
      : [];

    return storedProviderSummaryItemSchema.parse({
      ...payload,
      keyRecordIds,
      providerId: input.providerId,
      providerName: input.providerName,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      console.error(
        `${provider} provider summary failed schema validation:`,
        error.flatten(),
      );
      throw new Error(
        `${provider} provider summary did not match the expected schema`,
      );
    }

    throw error;
  }
};
