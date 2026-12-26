import { describe, expect, it } from "vitest";
import { buildAnthropicModelOptions, buildGoogleModelOptions } from "./native-options";

const thinking = (name: string) => buildAnthropicModelOptions(name).providerOptions.anthropic?.thinking;
const adaptive = { type: "adaptive", display: "summarized" };
const bound = { ...adaptive, blockBinding: { prefixMismatchBehavior: "drop_block" } };

describe("buildAnthropicModelOptions", () => {
  it.each([
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-opus-5-6",
    "claude-sonnet-5-5",
    "claude-haiku-5-5",
    // Not in the AI SDK.
    "claude-mythos-5-2",
    "claude-opus-6",
  ])("lets %s drop the thinking of a changed conversation", (name) => {
    expect(thinking(name)).toEqual(bound);
  });

  it.each(["claude-opus-5", "claude-fable-5", "claude-opus-4-8", "claude-sonnet-4-6", "anthropic/claude-opus-4.6"])(
    "asks %s for a summary of the thinking only",
    (name) => {
      expect(thinking(name)).toEqual(adaptive);
    },
  );

  it.each([
    "claude-haiku-4-5",
    "claude-haiku-4-5-20251001",
    "claude-sonnet-4-20250514",
    "claude-opus-4-1",
    "claude-3-7-sonnet-latest",
    "anthropic/claude-sonnet-4.5",
  ])("leaves the thinking of %s, which is not adaptive, to the reasoning effort", (name) => {
    expect(thinking(name)).toBeUndefined();
    expect(buildAnthropicModelOptions(name, "low").reasoning).toBe("low");
  });

  it("sends no reasoning for the default of the model", () => {
    expect(buildAnthropicModelOptions("claude-opus-5-6", "")).not.toHaveProperty("reasoning");
  });
});

describe("buildGoogleModelOptions", () => {
  it.each([
    ["gemini-4-carbon", true],
    ["gemini-helium", true],
    ["gemini-2.5-flash", true],
    ["gemini-2.0-flash", false],
    ["gemma-4-31b-it", false],
  ])("asks for the thoughts of %s, with the effort: %s", (name, thinks) => {
    expect(buildGoogleModelOptions(name, "high")).toEqual(
      thinks
        ? { reasoning: "high", providerOptions: { google: { thinkingConfig: { includeThoughts: true } } } }
        : { providerOptions: { google: {} } },
    );
  });
});
