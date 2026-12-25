import { describe, expect, it } from "vitest";
import { basePromptToStore, DEFAULT_BASE_PROMPT } from "./base-prompt";

describe("basePromptToStore", () => {
  it("stores nothing for the default and for a blank text", () => {
    expect(basePromptToStore(`${DEFAULT_BASE_PROMPT}\n`)).toBe("");
    expect(basePromptToStore("  \n")).toBe("");
  });

  it("stores a text of the user, trimmed", () => {
    expect(basePromptToStore(" Mine. \n")).toBe("Mine.");
  });
});
