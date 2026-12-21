import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { ExtractionTier } from "@azime/contracts";
import { getGeminiThinkingConfig } from "../reasoningConfig.js";

const getProjectId = () => process.env.GCP_PROJECT_ID;

const getLocation = () => process.env.GCP_LOCATION ?? "global";

export const getGeminiModelName = () =>
  process.env.GEMINI_MODEL ?? "gemini-3.8-flash";

export const getGeminiExtractionConfig = (tier: ExtractionTier) => {
  if (tier === "fast") {
    return {
      model: process.env.GEMINI_FAST_MODEL?.trim() || getGeminiModelName(),
      thinkingConfig: getGeminiThinkingConfig("GEMINI_FAST") ?? {
        thinkingLevel: ThinkingLevel.LOW,
      },
    };
  }

  return {
    model: getGeminiModelName(),
    thinkingConfig: getGeminiThinkingConfig("GEMINI"),
  };
};

export const getGeminiClient = () => {
  const project = getProjectId();

  if (!project) {
    throw new Error("GCP_PROJECT_ID is required for Gemini summarization");
  }

  return new GoogleGenAI({
    vertexai: true,
    project,
    location: getLocation(),
    // Priority PayGo: served ahead of standard traffic when Google's shared capacity
    // is full (standard returns 429s), at a higher token price.
    // https://docs.cloud.google.com/gemini/platform/models/consumption-options/paygo/priority
    httpOptions: {
      headers: {
        "X-Vertex-AI-LLM-Request-Type": "shared",
        "X-Vertex-AI-LLM-Shared-Request-Type": "priority",
      },
    },
  });
};
