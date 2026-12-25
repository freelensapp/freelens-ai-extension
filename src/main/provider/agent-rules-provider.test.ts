import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_BASE_PROMPT } from "../../common/agent/base-prompt";
import { PreferencesStore } from "../../common/store";
import { agentInstructions } from "./agent-rules-provider";

const store = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

afterEach(() => PreferencesStore.resetInstance());

describe("agentInstructions", () => {
  it("is the default base prompt until the user turns their own on", () => {
    store().basePrompt = "You only read.";
    expect(agentInstructions()).toBe(DEFAULT_BASE_PROMPT);

    store().basePromptEnabled = true;
    expect(agentInstructions()).toBe("You only read.");
  });

  it("falls back to the default for a blank prompt", () => {
    store().basePromptEnabled = true;
    store().basePrompt = " \n";
    expect(agentInstructions()).toBe(DEFAULT_BASE_PROMPT);
  });

  it("appends the custom rules to the user's own prompt too", () => {
    store().basePromptEnabled = true;
    store().basePrompt = "You only read.";
    store().customAgentRules = "Be brief.";
    expect(agentInstructions()).toMatch(/^You only read\.[^]*<custom_rules>[^]*Be brief\./);
  });
});
