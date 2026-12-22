import OpenAI from "openai";
import { generateWithClaude } from "./claude/client.js";
import { ZodError, z } from "zod";
import {
  buildSynthesisUserPrompt,
  caseSummarySystemPrompt,
} from "./clinicalSummaryPrompt.js";
import {
  buildCompressedCaseSummaryInput,
  type ConservativeCareRollup,
} from "./conservativeCareRollup.js";
import { isDegenerateSummaryText } from "./makeProviderSummary.js";
import {
  getEffectivePassModelConfig,
  type ResolvedPassModelConfig,
} from "./passModelConfig.js";
import type { DocumentExtractionArtifacts } from "../queries/caseArtifactQueries.js";
import {
  caseClinicalSummarySchema,
  storedCaseClinicalSummarySchema,
  type ProviderSummary,
  type StoredCaseClinicalSummary,
} from "@azime/contracts";
import { getGeminiClient, getGeminiModelName } from "./gemini/client.js";
import { PatientCase } from "../db/schema.js";

type GeneratedResponse = {
  model: string;
  text: string;
};

const toResponseJsonSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { target: "draft-7" });

const generateWithGemini = async (
  prompt: string,
  meta: { recordCount: number; rollupCount: number },
  modelConfig: ResolvedPassModelConfig,
): Promise<GeneratedResponse> => {
  const model = modelConfig.model ?? getGeminiModelName();
  const thinkingConfig = modelConfig.geminiThinkingConfig;
  const responseJsonSchema = toResponseJsonSchema(caseClinicalSummarySchema);
  const response = await getGeminiClient().models.generateContent({
    model,
    contents: [prompt],
    config: {
      systemInstruction: caseSummarySystemPrompt,
      responseMimeType: "application/json",
      responseJsonSchema,
      thinkingConfig,
    },
  });

  const finishReason = response.candidates?.[0]?.finishReason;
  console.log(
    `Gemini case summary: records=${meta.recordCount}, rollups=${meta.rollupCount}, model=${model}, thinking=${thinkingConfig?.thinkingLevel ?? "default"}, finishReason=${finishReason ?? "unknown"}, trafficType=${response.usageMetadata?.trafficType ?? "unknown"}, tokens=${response.usageMetadata?.totalTokenCount ?? "unknown"}, chars=${response.text?.length ?? 0}`,
  );

  if (finishReason && finishReason !== "STOP") {
    throw new Error(
      `Gemini case summary terminated abnormally (finishReason=${finishReason})`,
    );
  }

  if (!response.text) {
    throw new Error("Gemini returned an empty case summary response");
  }

  return { model, text: response.text };
};

const generateWithOpenAI = async (
  prompt: string,
  modelConfig: ResolvedPassModelConfig,
): Promise<GeneratedResponse> => {
  const model = modelConfig.model;

  if (!model) {
    throw new Error(
      "CASE_SUMMARY_OPENAI_MODEL is required when CASE_SUMMARY_PROVIDER=openai",
    );
  }

  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY is required when case summary uses OpenAI",
    );
  }

  const response = await new OpenAI({ apiKey }).responses.create({
    model,
    instructions: caseSummarySystemPrompt,
    input: prompt,
    store: false,
    reasoning: modelConfig.openAIReasoning,
    text: {
      format: {
        type: "json_schema",
        name: "case_clinical_summary",
        strict: true,
        schema: toResponseJsonSchema(caseClinicalSummarySchema),
      },
    },
  });

  if (!response.output_text) {
    throw new Error("OpenAI returned an empty case summary response");
  }

  return { model, text: response.output_text };
};

export const makeCaseSummary = async (
  aggregateInput: DocumentExtractionArtifacts,
  caseBaseData: Partial<PatientCase>,
  providerSummaries?: readonly ProviderSummary[],
): Promise<StoredCaseClinicalSummary> => {
  const modelConfig = await getEffectivePassModelConfig("caseSummary");
  const { provider } = modelConfig;
  const { records, conservativeCareRollups } = buildCompressedCaseSummaryInput(
    aggregateInput,
    providerSummaries,
    caseBaseData.injuries,
  );
  const prompt = buildSynthesisUserPrompt(
    records,
    caseBaseData,
    conservativeCareRollups as ConservativeCareRollup[],
  );

  const response =
    provider === "claude"
      ? await generateWithClaude({
          envPrefix: "CASE_SUMMARY",
          model: modelConfig.model,
          effort: modelConfig.claudeEffort,
          systemPrompt: caseSummarySystemPrompt,
          prompt,
          schema: caseClinicalSummarySchema,
        })
      : provider === "openai"
        ? await generateWithOpenAI(prompt, modelConfig)
        : await generateWithGemini(
            prompt,
            {
              recordCount: records.length,
              rollupCount: conservativeCareRollups.length,
            },
            modelConfig,
          );

  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(response.text);
  } catch {
    throw new Error(`${provider} returned invalid case summary JSON`);
  }

  try {
    const payload = caseClinicalSummarySchema.parse(parsedJson);
    if (isDegenerateSummaryText(payload.caseWideSummary)) {
      const preview = payload.caseWideSummary.trim().slice(0, 40);
      console.error(
        `${provider} (${response.model}) returned degenerate case summary: ${JSON.stringify(preview)}`,
      );
      throw new Error(
        `${provider} (${response.model}) returned a degenerate case summary (${JSON.stringify(preview)})`,
      );
    }

    return storedCaseClinicalSummarySchema.parse({
      ...payload,
      // treatmentHistory: payload.treatmentHistory.map((treatment) => ({
      //   ...treatment,
      //   id: randomUUID(),
      // })),
      schemaVersion: "v2",
      sourceMetadata: {
        provider,
        model: response.model,
        sourceRecordCount: aggregateInput.length,
      },
    });
  } catch (error) {
    if (error instanceof ZodError) {
      console.error(
        `${provider} case summary failed schema validation:`,
        error.flatten(),
      );
      throw new Error(
        `${provider} case summary did not match the expected schema`,
      );
    }

    throw error;
  }
};
