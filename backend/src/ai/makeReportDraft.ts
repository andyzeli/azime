import OpenAI from "openai";
import { generateWithClaude } from "./claude/client.js";
import type { CaseReportResponse, DraftInput } from "@azime/contracts";
import { getGeminiClient, getGeminiModelName } from "./gemini/client.js";
import {
  getEffectivePassModelConfig,
  type ResolvedPassModelConfig,
} from "./passModelConfig.js";
import { buildReportDraftRequest } from "./reportDraftPrompt.js";

type Source = NonNullable<CaseReportResponse["source"]>;

const generateWithGemini = async (
  prompt: string,
  systemPrompt: string,
  modelConfig: ResolvedPassModelConfig,
) => {
  const model = modelConfig.model ?? getGeminiModelName();
  const response = await getGeminiClient().models.generateContent({
    model,
    contents: [prompt],
    config: {
      systemInstruction: systemPrompt,
      thinkingConfig: modelConfig.geminiThinkingConfig,
    },
  });
  return { model, text: response.text };
};

const generateWithOpenAI = async (
  prompt: string,
  systemPrompt: string,
  modelConfig: ResolvedPassModelConfig,
) => {
  const model = modelConfig.model;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!model)
    throw new Error(
      "REPORT_DRAFT_OPENAI_MODEL is required when REPORT_DRAFT_PROVIDER=openai",
    );
  if (!apiKey)
    throw new Error(
      "OPENAI_API_KEY is required when report draft uses OpenAI",
    );
  const response = await new OpenAI({ apiKey }).responses.create({
    model,
    instructions: systemPrompt,
    input: prompt,
    store: false,
    reasoning: modelConfig.openAIReasoning,
  });
  return { model, text: response.output_text };
};

// The whole report as Markdown. The only output check is that it is not empty;
// reportFactCheck flags missing decided values when the draft is shown.
export const makeReportDraft = async (
  input: DraftInput,
): Promise<{ report: string; source: Source }> => {
  const modelConfig = await getEffectivePassModelConfig("reportDraft");
  const { provider } = modelConfig;
  const { userPrompt, systemPrompt } = buildReportDraftRequest(input);
  const { model, text } =
    provider === "claude"
      ? await generateWithClaude({
          envPrefix: "REPORT_DRAFT",
          model: modelConfig.model,
          effort: modelConfig.claudeEffort,
          systemPrompt,
          prompt: userPrompt,
        })
      : provider === "openai"
        ? await generateWithOpenAI(userPrompt, systemPrompt, modelConfig)
        : await generateWithGemini(userPrompt, systemPrompt, modelConfig);
  // Models sometimes wrap the whole answer in a code fence.
  const report = (text ?? "")
    .trim()
    .replace(/^```(?:markdown|md)?\n([\s\S]*)\n```$/, "$1")
    .trim();
  if (!report) throw new Error(`${provider} returned an empty report`);
  return { report, source: { provider, model } };
};
