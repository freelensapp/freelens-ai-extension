import { describe, expect, it } from "vitest";
import { AIProviders, type CustomModel } from "./ai-models";
import { addModel, hasModel, normalizeModelName, removeModel } from "./model-list";

const models = (): CustomModel[] => [
  { provider: AIProviders.OPEN_AI, name: "gpt-5.5" },
  { provider: AIProviders.OPEN_AI, name: "gpt-5.4" },
];

describe("normalizeModelName", () => {
  it("trims surrounding whitespace", () => {
    expect(normalizeModelName("  gpt-5.5  ")).toBe("gpt-5.5");
  });

  it("returns an empty string for whitespace-only input", () => {
    expect(normalizeModelName("   ")).toBe("");
  });
});

describe("hasModel", () => {
  it("matches on provider + name", () => {
    expect(hasModel(models(), AIProviders.OPEN_AI, "gpt-5.5")).toBe(true);
    expect(hasModel(models(), AIProviders.OPEN_AI, "gpt-4.1")).toBe(false);
  });
});

describe("addModel", () => {
  it("appends a new model and trims the name", () => {
    const result = addModel(models(), AIProviders.OPEN_AI, "  gpt-4.1 ");
    expect(result).toHaveLength(3);
    expect(result[2]).toEqual({ provider: AIProviders.OPEN_AI, name: "gpt-4.1" });
  });

  it("does not mutate the input list", () => {
    const input = models();
    addModel(input, AIProviders.OPEN_AI, "gpt-4.1");
    expect(input).toHaveLength(2);
  });

  it("ignores empty / whitespace-only names", () => {
    const input = models();
    expect(addModel(input, AIProviders.OPEN_AI, "   ")).toBe(input);
  });

  it("ignores duplicates of the same provider + name", () => {
    const input = models();
    expect(addModel(input, AIProviders.OPEN_AI, "gpt-5.5")).toBe(input);
  });
});

describe("removeModel", () => {
  it("removes the model of that provider only, without mutating the input", () => {
    const same = { provider: AIProviders.ANTHROPIC, name: "gpt-5.5" };
    const input = [...models(), same];

    expect(removeModel(input, { ...same })).toEqual(models());
    expect(input).toHaveLength(3);
  });
});
