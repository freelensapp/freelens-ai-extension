import { describe, expect, it } from "vitest";
import { AIProviders, type CustomModel } from "./ai-models";
import { buildAgentReadinessInput, isAgentConfigured } from "./chat-readiness";

const openAiModels: CustomModel[] = [
  { provider: AIProviders.OPEN_AI, name: "gpt-5.5" },
  { provider: AIProviders.OPEN_AI, name: "gpt-5.4" },
];

const openAi = { models: openAiModels, selectedModel: "gpt-5.5" };

describe("isAgentConfigured", () => {
  it("is false when the model list is empty", () => {
    expect(isAgentConfigured({ models: [], selectedModel: "", hasOpenAIKey: true })).toBe(false);
  });

  it("needs a key for an OpenAI model", () => {
    expect(isAgentConfigured({ ...openAi, hasOpenAIKey: false })).toBe(false);
    expect(isAgentConfigured({ ...openAi, hasOpenAIKey: true })).toBe(true);
  });

  it("falls back to the first model's provider when the selection does not match", () => {
    expect(isAgentConfigured({ ...openAi, selectedModel: "unknown", hasOpenAIKey: false })).toBe(false);
    expect(isAgentConfigured({ ...openAi, selectedModel: "unknown", hasOpenAIKey: true })).toBe(true);
  });
});

describe("buildAgentReadinessInput", () => {
  it.each([
    { openAIKeySaved: false, openAIKeyFromEnvironment: false, configured: false },
    { openAIKeySaved: true, openAIKeyFromEnvironment: false, configured: true },
    { openAIKeySaved: false, openAIKeyFromEnvironment: true, configured: true },
  ])(
    "with a saved key: $openAIKeySaved, one of the environment: $openAIKeyFromEnvironment",
    ({ configured, ...flags }) => {
      expect(isAgentConfigured(buildAgentReadinessInput({ ...openAi, ...flags }))).toBe(configured);
    },
  );
});
