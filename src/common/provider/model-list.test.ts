import { describe, expect, it } from "vitest";
import { AIProviders, type CustomModel, DEFAULT_MODELS } from "./ai-models";
import { addModel, hasModel, normalizeModelName, removeModelAt, resolveSelectedModel } from "./model-list";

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

describe("removeModelAt", () => {
  it("removes the entry at the given index without mutating the input", () => {
    const input = models();
    const result = removeModelAt(input, 0);
    expect(result).toEqual([{ provider: AIProviders.OPEN_AI, name: "gpt-5.4" }]);
    expect(input).toHaveLength(2);
  });
});

describe("resolveSelectedModel", () => {
  const { OPEN_AI, ANTHROPIC } = AIProviders;

  it("keeps a selection that still exists", () => {
    expect(resolveSelectedModel(models(), { provider: OPEN_AI, name: "gpt-5.4" })?.name).toBe("gpt-5.4");
  });

  it("tells the same name under two providers apart", () => {
    const both = [
      { provider: OPEN_AI, name: "claude-opus-5-6" },
      { provider: ANTHROPIC, name: "claude-opus-5-6" },
    ];
    expect(resolveSelectedModel(both, { provider: ANTHROPIC, name: "claude-opus-5-6" })).toBe(both[1]);
  });

  it("finds the selection of an earlier version by its name", () => {
    expect(resolveSelectedModel(models(), { name: "gpt-5.4" })).toEqual({ provider: OPEN_AI, name: "gpt-5.4" });
  });

  it("falls back to the first model when the selection is missing", () => {
    expect(resolveSelectedModel(models(), { provider: OPEN_AI, name: "removed-model" })?.name).toBe("gpt-5.5");
    expect(resolveSelectedModel([...DEFAULT_MODELS], { name: "" })).toBe(DEFAULT_MODELS[0]);
  });

  it("finds none in an empty list", () => {
    expect(resolveSelectedModel([], { provider: OPEN_AI, name: "gpt-5.5" })).toBeUndefined();
  });
});
