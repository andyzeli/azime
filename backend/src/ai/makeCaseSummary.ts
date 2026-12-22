import { getGeminiThinkingConfig, getOpenAIReasoning } from "./reasoningConfig.js";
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
import type { DocumentExtractionArtifacts } from "../queries/caseArtifactQueries.js";
import {
  caseClinicalSummarySchema,
  caseSummaryProviderSchema,
  storedCaseClinicalSummarySchema,
  type CaseSummaryProvider,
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

const getCaseSummaryProvider = (): CaseSummaryProvider => {
  const provider = process.env.CASE_SUMMARY_PROVIDER ?? "gemini";
  const parsedProvider = caseSummaryProviderSchema.safeParse(provider);

  if (!parsedProvider.success) {
    throw new Error(
      `CASE_SUMMARY_PROVIDER must be "gemini", "openai", or "claude"; received "${provider}"`,
    );
  }

  return parsedProvider.data;
};

const generateWithGemini = async (
  prompt: string,
  meta: { recordCount: number; rollupCount: number },
): Promise<GeneratedResponse> => {
  const model = process.env.CASE_SUMMARY_GEMINI_MODEL ?? getGeminiModelName();
  const thinkingConfig = getGeminiThinkingConfig("CASE_SUMMARY_GEMINI");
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
): Promise<GeneratedResponse> => {
  const model = process.env.CASE_SUMMARY_OPENAI_MODEL;

  if (!model) {
    throw new Error(
      "CASE_SUMMARY_OPENAI_MODEL is required when CASE_SUMMARY_PROVIDER=openai",
    );
  }

  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY is required when CASE_SUMMARY_PROVIDER=openai",
    );
  }

  const response = await new OpenAI({ apiKey }).responses.create({
    model,
    instructions: caseSummarySystemPrompt,
    input: prompt,
    store: false,
    reasoning: getOpenAIReasoning("CASE_SUMMARY"),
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
  const provider = getCaseSummaryProvider();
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
          model: process.env.CASE_SUMMARY_CLAUDE_MODEL,
          systemPrompt: caseSummarySystemPrompt,
          prompt,
          schema: caseClinicalSummarySchema,
        })
      : provider === "openai"
        ? await generateWithOpenAI(prompt)
        : await generateWithGemini(prompt, {
            recordCount: records.length,
            rollupCount: conservativeCareRollups.length,
          });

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
