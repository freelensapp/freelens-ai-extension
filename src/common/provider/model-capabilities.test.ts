import { describe, expect, it } from "vitest";
import { DEFAULT_OPENAI_BASE_URL } from "./ai-models";
import {
  acceptsReasoningEffort,
  emitsDsmlToolCalls,
  isOpenAIBaseUrl,
  isOpenAIModel,
  isReasoningModel,
  requiresResponsesApi,
  supportsTemperature,
} from "./model-capabilities";

describe("isReasoningModel", () => {
  it.each([
    "o1",
    "openai/o3",
    "o3-mini",
    "O1-preview",
    "gpt-5",
    "gpt-5.4",
    "gpt-5.5",
    "gpt-5.4-mini",
    "gpt-6-astra",
    "gpt-6.1-sol",
    "gpt-6.1-terra",
    "gpt-6-luna",
  ])("treats %s as a reasoning model", (name) => {
    expect(isReasoningModel(name)).toBe(true);
  });

  it.each(["gpt-4.1", "gpt-4o", "gpt-3.5-turbo", "text-embedding-3-small", ""])(
    "treats %s as a non-reasoning model",
    (name) => {
      expect(isReasoningModel(name)).toBe(false);
    },
  );
});

describe("requiresResponsesApi", () => {
  it.each([
    "gpt-6-astra",
    "gpt-6.1-sol",
    "gpt-6.1-terra",
    "gpt-6-luna",
    "openai/GPT-6.1-sol",
    "gpt-5.6-cyber",
    "gpt-5.4-pro",
    "gpt-5.5-pro",
    "gpt-5.3-codex",
  ])("uses the Responses API for %s", (name) => {
    expect(requiresResponsesApi(name)).toBe(true);
  });

  it.each(["gpt-5.5", "gpt-5.4", "gpt-5.4-mini", "gpt-4.1", "o3-mini", "deepseek-v4-pro", "qwen3-235b", ""])(
    "keeps Chat Completions for %s",
    (name) => {
      expect(requiresResponsesApi(name)).toBe(false);
    },
  );
});

describe("isOpenAIModel", () => {
  it.each(["gpt-4.1", "openai/gpt-5.5", "o3-mini", "chatgpt-4o-latest"])("counts %s as a model of OpenAI", (name) => {
    expect(isOpenAIModel(name)).toBe(true);
  });

  it.each(["gpt-oss:20b", "qwen3:8b", "deepseek-v4-pro", "claude-opus-5-6", "olmo-2"])("leaves out %s", (name) => {
    expect(isOpenAIModel(name)).toBe(false);
  });
});

describe("acceptsReasoningEffort", () => {
  it.each(["gpt-5.5", "o3-mini", "qwen3:8b", "deepseek-v4-pro"])("is true for %s", (name) => {
    expect(acceptsReasoningEffort(name)).toBe(true);
  });

  it.each(["gpt-4.1", "llama3.2:3b", "claude-opus-5-6", ""])("is false for %s", (name) => {
    expect(acceptsReasoningEffort(name)).toBe(false);
  });
});

describe("emitsDsmlToolCalls", () => {
  it.each(["deepseek-v4-pro", "deepseek-reasoner", "DeepSeek-V4"])(
    "flags DeepSeek model %s as DSML-emitting",
    (name) => {
      expect(emitsDsmlToolCalls(name)).toBe(true);
    },
  );

  it.each(["gpt-5.5", "gpt-4o", "qwen3-235b", "o3-mini", ""])("does not flag %s", (name) => {
    expect(emitsDsmlToolCalls(name)).toBe(false);
  });
});

describe("supportsTemperature", () => {
  it.each(["gpt-5.5", "o1", "claude-opus-5-6", "anthropic/claude-sonnet-5.6", "anthropic-current/sonnet-current"])(
    "leaves the temperature out for %s",
    (name) => {
      expect(supportsTemperature(name)).toBe(false);
    },
  );

  it.each(["gpt-4.1", "gpt-4o", "deepseek-v4-pro", "qwen3:8b", "gemini-4-hydrogen"])("keeps it for %s", (name) => {
    expect(supportsTemperature(name)).toBe(true);
  });
});

describe("isOpenAIBaseUrl", () => {
  it("matches the OpenAI API with or without a trailing slash, and nothing else", () => {
    expect(isOpenAIBaseUrl(DEFAULT_OPENAI_BASE_URL)).toBe(true);
    expect(isOpenAIBaseUrl(` ${DEFAULT_OPENAI_BASE_URL}/ `)).toBe(true);
    expect(isOpenAIBaseUrl("https://gateway.example.com/v1")).toBe(false);
  });
});
