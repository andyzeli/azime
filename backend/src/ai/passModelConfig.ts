import { ThinkingLevel, type ThinkingConfig } from "@google/genai";
import type { Reasoning } from "openai/resources/shared.js";
import {
  aiModelProviderSchema,
  getAiModelPresetOption,
  type AiDownstreamPassKey,
  type AiModelProvider,
  type AiModelSettings,
  type AiModelSettingsResponse,
  type ExtractionModelPreset,
  type ExtractionTier,
} from "@azime/contracts";
import {
  getGeminiExtractionConfig,
  getGeminiModelName,
} from "./gemini/client.js";
import {
  getClaudeEffort,
  getGeminiThinkingConfig,
  getOpenAIReasoning,
} from "./reasoningConfig.js";
import { getAiModelSettings } from "../queries/aiModelSettingsQueries.js";

export type ClaudeEffort = ReturnType<typeof getClaudeEffort>;

export type ResolvedPassModelConfig = {
  provider: AiModelProvider;
  model: string | undefined;
  geminiThinkingConfig?: ThinkingConfig;
  openAIReasoning?: Reasoning;
  claudeEffort?: ClaudeEffort;
};

const thinkingLevelMap = {
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
} as const;

type PassEnvSpec = {
  prefix: string;
  fallbackPrefix?: string;
};

const passEnvSpecs: Record<AiDownstreamPassKey, PassEnvSpec> = {
  providerSummary: {
    prefix: "PROVIDER_SUMMARY",
    fallbackPrefix: "CASE_SUMMARY",
  },
  caseSummary: { prefix: "CASE_SUMMARY" },
  preExamAnalysis: { prefix: "PRE_EXAM_ANALYSIS" },
  refinedAnalysis: { prefix: "REFINED_ANALYSIS" },
  postExamAnalysis: { prefix: "POST_EXAM_ANALYSIS" },
  reportDraft: { prefix: "REPORT_DRAFT" },
};

export function resolvePassModelConfig(
  pass: AiDownstreamPassKey,
  settings?: AiModelSettings | null,
): ResolvedPassModelConfig {
  const preset = settings?.[pass] ?? null;

  if (preset) {
    const option = getAiModelPresetOption(preset);
    if (option.provider === "gemini") {
      return {
        provider: "gemini",
        model: option.model,
        geminiThinkingConfig: {
          thinkingLevel: thinkingLevelMap[option.thinkingLevel],
        },
      };
    }
    if (option.provider === "openai") {
      return {
        provider: "openai",
        model: option.model,
        openAIReasoning: { effort: option.effort },
      };
    }
    return {
      provider: "claude",
      model: option.model,
      claudeEffort: option.effort,
    };
  }

  const { prefix, fallbackPrefix } = passEnvSpecs[pass];
  const rawProvider =
    process.env[`${prefix}_PROVIDER`] ??
    (fallbackPrefix ? process.env[`${fallbackPrefix}_PROVIDER`] : undefined) ??
    "gemini";
  const provider = aiModelProviderSchema.parse(rawProvider);

  if (provider === "gemini") {
    const model =
      process.env[`${prefix}_GEMINI_MODEL`] ??
      (fallbackPrefix
        ? process.env[`${fallbackPrefix}_GEMINI_MODEL`]
        : undefined) ??
      getGeminiModelName();
    return {
      provider,
      model,
      geminiThinkingConfig: getGeminiThinkingConfig(`${prefix}_GEMINI`),
    };
  }

  if (provider === "openai") {
    const model =
      process.env[`${prefix}_OPENAI_MODEL`] ??
      (fallbackPrefix
        ? process.env[`${fallbackPrefix}_OPENAI_MODEL`]
        : undefined);
    return {
      provider,
      model,
      openAIReasoning: getOpenAIReasoning(prefix),
    };
  }

  const model =
    process.env[`${prefix}_CLAUDE_MODEL`] ??
    (fallbackPrefix
      ? process.env[`${fallbackPrefix}_CLAUDE_MODEL`]
      : undefined);
  return {
    provider,
    model,
    claudeEffort: getClaudeEffort(prefix),
  };
}

export async function getEffectivePassModelConfig(
  pass: AiDownstreamPassKey,
): Promise<ResolvedPassModelConfig> {
  const settings = await getAiModelSettings().catch(() => null);
  return resolvePassModelConfig(pass, settings);
}

export function resolveExtractionModelConfig(
  selection: {
    preset?: ExtractionModelPreset;
    tier?: ExtractionTier;
  } = {},
  settings?: AiModelSettings | null,
) {
  if (selection.preset) {
    return getGeminiExtractionConfig({ preset: selection.preset });
  }

  const settingsPreset =
    selection.tier === "fast"
      ? settings?.extractionFast
      : settings?.extractionStandard;

  if (settingsPreset) {
    return getGeminiExtractionConfig({ preset: settingsPreset });
  }

  return getGeminiExtractionConfig(selection);
}

export function getConfiguredProviders(): AiModelSettingsResponse["configuredProviders"] {
  return {
    gemini: Boolean(process.env.GCP_PROJECT_ID?.trim()),
    openai: Boolean(process.env.OPENAI_API_KEY?.trim()),
    claude: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
  };
}

const describeThinking = (config: ThinkingConfig | undefined) => {
  if (!config) return null;
  if (config.thinkingLevel) return String(config.thinkingLevel).toLowerCase();
  if (config.thinkingBudget !== undefined) {
    return `budget ${config.thinkingBudget}`;
  }
  return null;
};

const describeResolvedPass = (pass: AiDownstreamPassKey): string => {
  try {
    const resolved = resolvePassModelConfig(pass, null);
    const model = resolved.model ?? "(model unset)";
    const detail =
      resolved.provider === "gemini"
        ? describeThinking(resolved.geminiThinkingConfig)
        : resolved.provider === "openai"
          ? (resolved.openAIReasoning?.effort ?? null)
          : (resolved.claudeEffort ?? null);
    return detail
      ? `${resolved.provider} · ${model} (${detail})`
      : `${resolved.provider} · ${model}`;
  } catch {
    return "env config error";
  }
};

const describeExtractionDefault = (tier: ExtractionTier): string => {
  try {
    const resolved = getGeminiExtractionConfig({ tier });
    const detail = describeThinking(resolved.thinkingConfig);
    return detail
      ? `gemini · ${resolved.model} (${detail})`
      : `gemini · ${resolved.model}`;
  } catch {
    return "env config error";
  }
};

export function describeEnvDefaults(): AiModelSettingsResponse["envDefaults"] {
  return {
    extractionStandard: describeExtractionDefault("standard"),
    extractionFast: describeExtractionDefault("fast"),
    providerSummary: describeResolvedPass("providerSummary"),
    caseSummary: describeResolvedPass("caseSummary"),
    preExamAnalysis: describeResolvedPass("preExamAnalysis"),
    refinedAnalysis: describeResolvedPass("refinedAnalysis"),
    postExamAnalysis: describeResolvedPass("postExamAnalysis"),
    reportDraft: describeResolvedPass("reportDraft"),
  };
}
