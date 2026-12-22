import OpenAI from "openai";
import { ZodError, z } from "zod";
import {
  recordReviewAnalysisSchema,
  storedRecordReviewAnalysisSchema,
  type RecordReviewInput,
  type StoredRecordReviewAnalysis,
} from "@azime/contracts";
import { generateWithClaude } from "./claude/client.js";
import { getGeminiClient, getGeminiModelName } from "./gemini/client.js";
import {
  getEffectivePassModelConfig,
  type ResolvedPassModelConfig,
} from "./passModelConfig.js";
import {
  buildRecordReviewAnalysisUserPrompt,
  recordReviewAnalysisSystemPrompt,
} from "./recordReviewAnalysisPrompt.js";

// Runs on the post-exam analysis settings (POST_EXAM_ANALYSIS_* / postExamAnalysis):
// same kind of pass, so the same provider, model and effort.
const PREFIX = "POST_EXAM_ANALYSIS";

const jsonSchema = () =>
  z.toJSONSchema(recordReviewAnalysisSchema, { target: "draft-7" });

const generateWithGemini = async (
  prompt: string,
  modelConfig: ResolvedPassModelConfig,
) => {
  const model = modelConfig.model ?? getGeminiModelName();
  const response = await getGeminiClient().models.generateContent({
    model,
    contents: [prompt],
    config: {
      systemInstruction: recordReviewAnalysisSystemPrompt,
      responseMimeType: "application/json",
      responseJsonSchema: jsonSchema(),
      thinkingConfig: modelConfig.geminiThinkingConfig,
    },
  });
  return { model, text: response.text };
};

const generateWithOpenAI = async (
  prompt: string,
  modelConfig: ResolvedPassModelConfig,
) => {
  const model = modelConfig.model;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!model)
    throw new Error(`${PREFIX}_OPENAI_MODEL is required when ${PREFIX}_PROVIDER=openai`);
  if (!apiKey)
    throw new Error("OPENAI_API_KEY is required when record review analysis uses OpenAI");
  const response = await new OpenAI({ apiKey }).responses.create({
    model,
    instructions: recordReviewAnalysisSystemPrompt,
    input: prompt,
    store: false,
    reasoning: modelConfig.openAIReasoning,
    text: {
      format: {
        type: "json_schema",
        name: "record_review_analysis",
        strict: true,
        schema: jsonSchema(),
      },
    },
  });
  return { model, text: response.output_text };
};

export const makeRecordReviewAnalysis = async (
  input: RecordReviewInput,
): Promise<StoredRecordReviewAnalysis> => {
  const modelConfig = await getEffectivePassModelConfig("postExamAnalysis");
  const { provider } = modelConfig;
  const prompt = buildRecordReviewAnalysisUserPrompt(input);
  const response =
    provider === "claude"
      ? await generateWithClaude({
          envPrefix: PREFIX,
          model: modelConfig.model,
          effort: modelConfig.claudeEffort,
          systemPrompt: recordReviewAnalysisSystemPrompt,
          prompt,
          schema: recordReviewAnalysisSchema,
        })
      : provider === "openai"
        ? await generateWithOpenAI(prompt, modelConfig)
        : await generateWithGemini(prompt, modelConfig);
  if (!response.text)
    throw new Error(`${provider} returned an empty record review analysis`);

  let payload;
  try {
    payload = recordReviewAnalysisSchema.parse(JSON.parse(response.text));
  } catch (error) {
    if (error instanceof ZodError)
      console.error(`${provider} record review analysis failed schema validation:`, error.flatten());
    throw new Error(`${provider} record review analysis did not match the expected schema`);
  }
  // Exactly one entry per injury, in the case's order, so each opinion lines up.
  const expected = input.caseContext.injuries.map((i) => i.id);
  if (JSON.stringify(payload.injuries.map((i) => i.injuryId)) !== JSON.stringify(expected))
    throw new Error(`${provider} record review analysis did not cover each injury once, in order`);

  return storedRecordReviewAnalysisSchema.parse({
    ...payload,
    schemaVersion: "rr-v1",
    sourceMetadata: { provider, model: response.model },
  });
};
