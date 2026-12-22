import assert from "node:assert/strict";
import test from "node:test";
import {
  aiDownstreamPassCatalog,
  aiModelPresetOptions,
  aiModelSettingsSchema,
  emptyAiModelSettings,
  extractionModelOptions,
} from "@azime/contracts";
import {
  describeEnvDefaults,
  getConfiguredProviders,
  resolveExtractionModelConfig,
  resolvePassModelConfig,
} from "../dist/ai/passModelConfig.js";

test("AI model presets exclude deprecated Argon and validate settings payloads", () => {
  assert.equal(
    aiModelPresetOptions.some((option) => option.id.includes("argon")),
    false,
  );
  assert.equal(
    extractionModelOptions.some((option) => option.id.includes("argon")),
    false,
  );

  assert.deepEqual(aiModelSettingsSchema.parse({}), emptyAiModelSettings());
  assert.deepEqual(
    aiModelSettingsSchema.parse({
      extractionStandard: "gemini-helium:high",
      extractionFast: "gemini-3.8-flash:low",
      providerSummary: "claude-sonnet-5-5:high",
      caseSummary: "claude-opus-5-5:high",
      preExamAnalysis: "gpt-6-astra:xhigh",
      refinedAnalysis: null,
      postExamAnalysis: "gpt-6.1-sol:high",
      reportDraft: "claude-opus-5-5:xhigh",
    }),
    {
      extractionStandard: "gemini-helium:high",
      extractionFast: "gemini-3.8-flash:low",
      providerSummary: "claude-sonnet-5-5:high",
      caseSummary: "claude-opus-5-5:high",
      preExamAnalysis: "gpt-6-astra:xhigh",
      refinedAnalysis: null,
      postExamAnalysis: "gpt-6.1-sol:high",
      reportDraft: "claude-opus-5-5:xhigh",
    },
  );

  assert.equal(
    aiModelSettingsSchema.safeParse({
      extractionStandard: "gemini-4-argon:high",
    }).success,
    false,
  );
  assert.equal(
    aiModelSettingsSchema.safeParse({
      providerSummary: "gemini-4-argon:high",
    }).success,
    false,
  );
  assert.equal(
    aiModelSettingsSchema.safeParse({
      extractionStandard: "claude-opus-5-5:high",
    }).success,
    false,
  );
});

test("resolvePassModelConfig applies explicit presets across Claude, OpenAI, and Gemini", () => {
  const settings = {
    ...emptyAiModelSettings(),
    providerSummary: "claude-sonnet-5-5:high",
    caseSummary: "claude-opus-5-5:xhigh",
    preExamAnalysis: "gpt-6-astra:xhigh",
    refinedAnalysis: "gpt-6.1-sol:high",
    postExamAnalysis: "gemini-helium:high",
    reportDraft: "gemini-4-neon:low",
  };

  assert.deepEqual(resolvePassModelConfig("providerSummary", settings), {
    provider: "claude",
    model: "claude-sonnet-5-5",
    claudeEffort: "high",
  });
  assert.deepEqual(resolvePassModelConfig("caseSummary", settings), {
    provider: "claude",
    model: "claude-opus-5-5",
    claudeEffort: "xhigh",
  });
  assert.deepEqual(resolvePassModelConfig("preExamAnalysis", settings), {
    provider: "openai",
    model: "gpt-6-astra",
    openAIReasoning: { effort: "xhigh" },
  });
  assert.deepEqual(resolvePassModelConfig("refinedAnalysis", settings), {
    provider: "openai",
    model: "gpt-6.1-sol",
    openAIReasoning: { effort: "high" },
  });
  assert.deepEqual(resolvePassModelConfig("postExamAnalysis", settings), {
    provider: "gemini",
    model: "gemini-helium",
    geminiThinkingConfig: { thinkingLevel: "HIGH" },
  });
  assert.deepEqual(resolvePassModelConfig("reportDraft", settings), {
    provider: "gemini",
    model: "gemini-4-neon",
    geminiThinkingConfig: { thinkingLevel: "LOW" },
  });
});

test("resolvePassModelConfig falls back to env vars including PROVIDER_SUMMARY -> CASE_SUMMARY", (t) => {
  const keys = [
    "PROVIDER_SUMMARY_PROVIDER",
    "PROVIDER_SUMMARY_CLAUDE_MODEL",
    "PROVIDER_SUMMARY_CLAUDE_EFFORT",
    "PROVIDER_SUMMARY_OPENAI_MODEL",
    "PROVIDER_SUMMARY_GEMINI_MODEL",
    "PROVIDER_SUMMARY_GEMINI_THINKING_LEVEL",
    "CASE_SUMMARY_PROVIDER",
    "CASE_SUMMARY_CLAUDE_MODEL",
    "CASE_SUMMARY_CLAUDE_EFFORT",
    "CASE_SUMMARY_OPENAI_MODEL",
    "CASE_SUMMARY_OPENAI_REASONING_EFFORT",
    "CASE_SUMMARY_GEMINI_MODEL",
    "CASE_SUMMARY_GEMINI_THINKING_LEVEL",
    "GEMINI_MODEL",
  ];
  const previous = keys.map((key) => process.env[key]);
  t.after(() =>
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    }),
  );
  keys.forEach((key) => delete process.env[key]);

  process.env.CASE_SUMMARY_PROVIDER = "claude";
  process.env.CASE_SUMMARY_CLAUDE_MODEL = "claude-opus-5-5";
  process.env.CASE_SUMMARY_CLAUDE_EFFORT = "high";

  assert.deepEqual(resolvePassModelConfig("caseSummary", emptyAiModelSettings()), {
    provider: "claude",
    model: "claude-opus-5-5",
    claudeEffort: "high",
  });
  // providerSummary inherits CASE_SUMMARY_PROVIDER and CASE_SUMMARY_CLAUDE_MODEL
  assert.deepEqual(resolvePassModelConfig("providerSummary", null), {
    provider: "claude",
    model: "claude-opus-5-5",
    claudeEffort: undefined,
  });

  process.env.PROVIDER_SUMMARY_PROVIDER = "openai";
  process.env.PROVIDER_SUMMARY_OPENAI_MODEL = "gpt-6.1-sol";
  assert.deepEqual(resolvePassModelConfig("providerSummary", null), {
    provider: "openai",
    model: "gpt-6.1-sol",
    openAIReasoning: undefined,
  });

  for (const pass of aiDownstreamPassCatalog) {
    assert.ok(resolvePassModelConfig(pass.key, null).provider);
  }
});

test("resolveExtractionModelConfig respects per-record override > settings > env", (t) => {
  const keys = [
    "GEMINI_MODEL",
    "GEMINI_THINKING_LEVEL",
    "GEMINI_FAST_MODEL",
    "GEMINI_FAST_THINKING_LEVEL",
  ];
  const previous = keys.map((key) => process.env[key]);
  t.after(() =>
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    }),
  );
  keys.forEach((key) => delete process.env[key]);
  process.env.GEMINI_MODEL = "gemini-3.8-flash";
  process.env.GEMINI_THINKING_LEVEL = "high";

  const settings = {
    ...emptyAiModelSettings(),
    extractionStandard: "gemini-helium:high",
    extractionFast: "gemini-4-neon:low",
  };

  // Explicit per-record preset wins over Settings
  assert.deepEqual(
    resolveExtractionModelConfig(
      { preset: "gemini-4-carbon:high", tier: "standard" },
      settings,
    ),
    {
      model: "gemini-4-carbon",
      thinkingConfig: { thinkingLevel: "HIGH" },
    },
  );

  // Settings win over env when no per-record preset is supplied
  assert.deepEqual(
    resolveExtractionModelConfig({ tier: "standard" }, settings),
    {
      model: "gemini-helium",
      thinkingConfig: { thinkingLevel: "HIGH" },
    },
  );
  assert.deepEqual(resolveExtractionModelConfig({ tier: "fast" }, settings), {
    model: "gemini-4-neon",
    thinkingConfig: { thinkingLevel: "LOW" },
  });

  // Null settings fall back to env
  assert.deepEqual(
    resolveExtractionModelConfig({ tier: "standard" }, emptyAiModelSettings()),
    {
      model: "gemini-3.8-flash",
      thinkingConfig: { thinkingLevel: "HIGH" },
    },
  );
});

test("getConfiguredProviders and describeEnvDefaults inspect environment state", (t) => {
  const keys = ["GCP_PROJECT_ID", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"];
  const previous = keys.map((key) => process.env[key]);
  t.after(() =>
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    }),
  );

  process.env.GCP_PROJECT_ID = "my-gcp-project";
  delete process.env.OPENAI_API_KEY;
  process.env.ANTHROPIC_API_KEY = "sk-ant-test";

  assert.deepEqual(getConfiguredProviders(), {
    gemini: true,
    openai: false,
    claude: true,
  });

  const defaults = describeEnvDefaults();
  assert.equal(typeof defaults.extractionStandard, "string");
  assert.equal(typeof defaults.extractionFast, "string");
  assert.equal(typeof defaults.providerSummary, "string");
  assert.equal(typeof defaults.reportDraft, "string");
});
