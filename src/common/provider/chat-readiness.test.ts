import { describe, expect, it } from "vitest";
import { AIProviders } from "./ai-models";
import { isAgentConfigured, type ReadinessPreferences } from "./chat-readiness";

const { OPEN_AI, ANTHROPIC } = AIProviders;

const preferences = (changes: Partial<ReadinessPreferences>): ReadinessPreferences => ({
  selection: { provider: OPEN_AI, name: "gpt-5.5" },
  savedKeys: [],
  environmentKeys: {},
  ...changes,
});

describe("isAgentConfigured", () => {
  it("is false without a model", () => {
    expect(isAgentConfigured(preferences({ selection: undefined, savedKeys: [OPEN_AI] }))).toBe(false);
  });

  it("needs a key of the provider of the selected model, saved or in the environment", () => {
    expect(isAgentConfigured(preferences({}))).toBe(false);
    expect(isAgentConfigured(preferences({ savedKeys: [OPEN_AI] }))).toBe(true);
    expect(isAgentConfigured(preferences({ environmentKeys: { [OPEN_AI]: "OPENAI_API_KEY" } }))).toBe(true);
    expect(isAgentConfigured(preferences({ savedKeys: [ANTHROPIC] }))).toBe(false);
  });
});
