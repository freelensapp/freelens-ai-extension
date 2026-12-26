import { describe, expect, it } from "vitest";
import { AIProviders } from "./ai-models";
import { takesReasoningEffort, toReasoningEffort } from "./reasoning-effort";

const { OPEN_AI, ANTHROPIC, GOOGLE } = AIProviders;

describe("takesReasoningEffort", () => {
  it.each([
    [ANTHROPIC, "claude-opus-5-6", true],
    [ANTHROPIC, "claude-haiku-4-5", true],
    // Through a gateway, where its thinking does not survive the tool calls.
    [OPEN_AI, "claude-opus-5-6", false],
    [OPEN_AI, "gpt-6-luna", true],
    [OPEN_AI, "gpt-4.1", false],
    [GOOGLE, "gemini-flash-latest", true],
    [GOOGLE, "gemini-2.0-flash", false],
  ])("knows for %s and %s: %s", (provider, name, expected) => {
    expect(takesReasoningEffort({ provider, name })).toBe(expected);
  });
});

describe("toReasoningEffort", () => {
  it("takes only the known efforts", () => {
    expect(toReasoningEffort("max")).toBe("max");
    expect(toReasoningEffort("")).toBeUndefined();
    expect(toReasoningEffort("unknown")).toBeUndefined();
  });
});
