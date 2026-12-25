import { describe, expect, it } from "vitest";
import { AIProviders } from "./ai-models";
import { isAgentConfigured, type ReadinessPreferences, usableModels } from "./chat-readiness";

const { OPEN_AI, ANTHROPIC } = AIProviders;

const gpt = { provider: OPEN_AI, name: "gpt-5.5" };
const claude = { provider: ANTHROPIC, name: "claude-opus-5-6" };
// The same model through a gateway.
const gatewayClaude = { provider: OPEN_AI, name: "claude-opus-5-6" };

const preferences = (changes: Partial<ReadinessPreferences>): ReadinessPreferences => ({
  models: [gpt, claude, gatewayClaude],
  selection: gpt,
  enabledProviders: [OPEN_AI, ANTHROPIC],
  savedKeys: [],
  environmentKeys: {},
  ...changes,
});

describe("isAgentConfigured", () => {
  it("is false without a model, or without a selected one", () => {
    expect(isAgentConfigured(preferences({ models: [], selection: undefined, savedKeys: [OPEN_AI] }))).toBe(false);
    expect(isAgentConfigured(preferences({ models: [claude], savedKeys: [OPEN_AI] }))).toBe(false);
  });

  it("needs a key of the provider of the selected model, saved or in the environment", () => {
    expect(isAgentConfigured(preferences({}))).toBe(false);
    expect(isAgentConfigured(preferences({ savedKeys: [OPEN_AI] }))).toBe(true);
    expect(isAgentConfigured(preferences({ environmentKeys: { [OPEN_AI]: "OPENAI_API_KEY" } }))).toBe(true);
    expect(isAgentConfigured(preferences({ savedKeys: [ANTHROPIC] }))).toBe(false);
  });

  it("tells a model of one provider from that of another with the same name", () => {
    expect(isAgentConfigured(preferences({ selection: claude, savedKeys: [OPEN_AI] }))).toBe(false);
    expect(isAgentConfigured(preferences({ selection: gatewayClaude, savedKeys: [OPEN_AI] }))).toBe(true);
  });

  it("is false while the provider of the selected model is turned off, whatever key it has", () => {
    const keys = { savedKeys: [OPEN_AI], environmentKeys: { [OPEN_AI]: "OPENAI_API_KEY" } };
    expect(isAgentConfigured(preferences({ ...keys, enabledProviders: [ANTHROPIC] }))).toBe(false);
  });
});

describe("usableModels", () => {
  it("lists the models of the providers with a key", () => {
    expect(usableModels(preferences({ savedKeys: [ANTHROPIC] }))).toEqual([claude]);
    expect(usableModels(preferences({ savedKeys: [ANTHROPIC, OPEN_AI], enabledProviders: [ANTHROPIC] }))).toEqual([
      claude,
    ]);
    expect(usableModels(preferences({}))).toEqual([]);
  });
});
