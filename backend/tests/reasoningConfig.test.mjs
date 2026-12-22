import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultExtractionModelPreset,
  defaultExtractionTier,
  extractionModelOptions,
  summarizeRecordRequestSchema,
} from "@azime/contracts";
import {
  getGeminiThinkingConfig,
  getOpenAIReasoning,
} from "../dist/ai/reasoningConfig.js";
import { getGeminiExtractionConfig } from "../dist/ai/gemini/client.js";

test("optional reasoning settings preserve defaults and validate explicit choices", (t) => {
  const prefix = "AZIME_TEST_REASONING";
  const effortKey = `${prefix}_OPENAI_REASONING_EFFORT`;
  const levelKey = `${prefix}_THINKING_LEVEL`;
  const budgetKey = `${prefix}_THINKING_BUDGET`;
  const keys = [effortKey, levelKey, budgetKey];
  const previous = keys.map((key) => process.env[key]);
  t.after(() => keys.forEach((key, index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  }));
  keys.forEach((key) => delete process.env[key]);
  assert.equal(getOpenAIReasoning(prefix), undefined);
  assert.equal(getGeminiThinkingConfig(prefix), undefined);
  keys.forEach((key) => { process.env[key] = " "; });
  assert.equal(getOpenAIReasoning(prefix), undefined);
  assert.equal(getGeminiThinkingConfig(prefix), undefined);

  process.env[effortKey] = " HIGH ";
  assert.deepEqual(getOpenAIReasoning(prefix), { effort: "high" });
  process.env[effortKey] = "ultra";
  assert.throws(() => getOpenAIReasoning(prefix), /OPENAI_REASONING_EFFORT/);

  process.env[levelKey] = "medium";
  assert.deepEqual(getGeminiThinkingConfig(prefix), { thinkingLevel: "MEDIUM" });
  process.env[budgetKey] = "0";
  assert.throws(() => getGeminiThinkingConfig(prefix), /Set only one/);
  process.env[budgetKey] = "";
  process.env[levelKey] = "ultra";
  assert.throws(() => getGeminiThinkingConfig(prefix), /THINKING_LEVEL/);
  process.env[levelKey] = "";
  for (const budget of [-1, 0, 8192]) {
    process.env[budgetKey] = String(budget);
    assert.deepEqual(getGeminiThinkingConfig(prefix), { thinkingBudget: budget });
  }
  for (const budget of ["-2", "1.5", "NaN", "Infinity"]) {
    process.env[budgetKey] = budget;
    assert.throws(() => getGeminiThinkingConfig(prefix), /THINKING_BUDGET/);
  }
});

test("extraction model presets default by record type and validate request payloads", () => {
  assert.equal(
    defaultExtractionModelPreset({
      documentType: "encounter",
      provider: { discipline: "chiropractic" },
    }),
    "gemini-3.8-flash:low",
  );
  assert.equal(
    defaultExtractionModelPreset({
      documentType: "therapy_note",
      provider: { discipline: "physical_therapy" },
    }),
    "gemini-3.8-flash:low",
  );
  assert.equal(
    defaultExtractionModelPreset({
      documentType: "encounter",
      provider: { discipline: "orthopedics" },
    }),
    "gemini-3.8-flash:high",
  );
  assert.equal(
    defaultExtractionModelPreset({
      documentType: "imaging_report",
      provider: null,
    }),
    "gemini-3.8-flash:high",
  );

  assert.equal(
    defaultExtractionTier({
      documentType: "encounter",
      provider: { discipline: "chiropractic" },
    }),
    "fast",
  );
  assert.equal(
    defaultExtractionTier({
      documentType: "encounter",
      provider: { discipline: "orthopedics" },
    }),
    "standard",
  );

  assert.deepEqual(summarizeRecordRequestSchema.parse({}), {});
  assert.deepEqual(
    summarizeRecordRequestSchema.parse({ preset: "gemini-helium:high" }),
    { preset: "gemini-helium:high" },
  );
  assert.deepEqual(summarizeRecordRequestSchema.parse({ tier: "fast" }), {
    tier: "fast",
  });
  assert.equal(
    summarizeRecordRequestSchema.safeParse({ preset: "gpt-6:high" }).success,
    false,
  );
  assert.equal(
    summarizeRecordRequestSchema.safeParse({ tier: "turbo" }).success,
    false,
  );
});

test("extraction Gemini config resolves explicit presets and legacy tier fallbacks", (t) => {
  const keys = [
    "GEMINI_MODEL",
    "GEMINI_THINKING_LEVEL",
    "GEMINI_THINKING_BUDGET",
    "GEMINI_FAST_MODEL",
    "GEMINI_FAST_THINKING_LEVEL",
    "GEMINI_FAST_THINKING_BUDGET",
  ];
  const previous = keys.map((key) => process.env[key]);
  t.after(() =>
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    }),
  );
  keys.forEach((key) => delete process.env[key]);

  for (const option of extractionModelOptions) {
    assert.deepEqual(getGeminiExtractionConfig({ preset: option.id }), {
      model: option.model,
      thinkingConfig: { thinkingLevel: option.thinkingLevel.toUpperCase() },
    });
  }

  process.env.GEMINI_MODEL = "gemini-4-neon";
  process.env.GEMINI_THINKING_LEVEL = "high";

  assert.deepEqual(getGeminiExtractionConfig({ tier: "standard" }), {
    model: "gemini-4-neon",
    thinkingConfig: { thinkingLevel: "HIGH" },
  });
  assert.deepEqual(getGeminiExtractionConfig({ tier: "fast" }), {
    model: "gemini-4-neon",
    thinkingConfig: { thinkingLevel: "LOW" },
  });

  process.env.GEMINI_FAST_MODEL = "gemini-3.8-flash";
  process.env.GEMINI_FAST_THINKING_LEVEL = "low";
  assert.deepEqual(getGeminiExtractionConfig({ tier: "fast" }), {
    model: "gemini-3.8-flash",
    thinkingConfig: { thinkingLevel: "LOW" },
  });
});
