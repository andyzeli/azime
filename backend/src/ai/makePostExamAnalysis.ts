import OpenAI from "openai";
import { generateWithClaude } from "./claude/client.js";
import { ZodError, z } from "zod";
import { getGeminiClient, getGeminiModelName } from "./gemini/client.js";
import {
  getEffectivePassModelConfig,
  type ResolvedPassModelConfig,
} from "./passModelConfig.js";
import {
  buildPostExamAnalysisUserPrompt,
  postExamAnalysisSystemPrompt,
  type PostExamInput,
} from "./postExamAnalysisPrompt.js";
import {
  postExamAnalysisSchema,
  storedPostExamAnalysisSchema,
  type StoredPostExamAnalysis,
} from "./postExamAnalysisSchema.js";

type GeneratedResponse = {
  model: string;
  text: string;
};

const toResponseJsonSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { target: "draft-7" });

const generateWithGemini = async (
  prompt: string,
  modelConfig: ResolvedPassModelConfig,
): Promise<GeneratedResponse> => {
  const model = modelConfig.model ?? getGeminiModelName();
  const response = await getGeminiClient().models.generateContent({
    model,
    contents: [prompt],
    config: {
      systemInstruction: postExamAnalysisSystemPrompt,
      responseMimeType: "application/json",
      responseJsonSchema: toResponseJsonSchema(postExamAnalysisSchema),
      thinkingConfig: modelConfig.geminiThinkingConfig,
    },
  });

  if (!response.text) {
    throw new Error("Gemini returned an empty post-exam analysis response");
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
      "POST_EXAM_ANALYSIS_OPENAI_MODEL is required when POST_EXAM_ANALYSIS_PROVIDER=openai",
    );
  }

  if (!apiKey) {
    throw new Error(
      "OPENAI_API_KEY is required when post-exam analysis uses OpenAI",
    );
  }

  const response = await new OpenAI({ apiKey }).responses.create({
    model,
    instructions: postExamAnalysisSystemPrompt,
    input: prompt,
    store: false,
    reasoning: modelConfig.openAIReasoning,
    text: {
      format: {
        type: "json_schema",
        name: "post_exam_analysis",
        strict: true,
        schema: toResponseJsonSchema(postExamAnalysisSchema),
      },
    },
  });

  if (!response.output_text) {
    throw new Error("OpenAI returned an empty post-exam analysis response");
  }

  return { model, text: response.output_text };
};

export const makePostExamAnalysis = async (
  input: PostExamInput,
): Promise<StoredPostExamAnalysis> => {
  const modelConfig = await getEffectivePassModelConfig("postExamAnalysis");
  const { provider } = modelConfig;
  const prompt = buildPostExamAnalysisUserPrompt(input);
  const response =
    provider === "claude"
      ? await generateWithClaude({
          envPrefix: "POST_EXAM_ANALYSIS",
          model: modelConfig.model,
          effort: modelConfig.claudeEffort,
          systemPrompt: postExamAnalysisSystemPrompt,
          prompt,
          schema: postExamAnalysisSchema,
        })
      : provider === "openai"
        ? await generateWithOpenAI(prompt, modelConfig)
        : await generateWithGemini(prompt, modelConfig);

  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(response.text);
  } catch {
    throw new Error(`${provider} returned invalid post-exam analysis JSON`);
  }

  try {
    const payload = postExamAnalysisSchema.parse(parsedJson);

    return storedPostExamAnalysisSchema.parse({
      ...payload,
      schemaVersion: "draft-v2",
      sourceMetadata: {
        provider,
        model: response.model,
      },
    });
  } catch (error) {
    if (error instanceof ZodError) {
      console.error(
        `${provider} post-exam analysis failed schema validation:`,
        error.flatten(),
      );
      throw new Error(
        `${provider} post-exam analysis did not match the expected schema`,
      );
    }

    throw error;
  }
};
