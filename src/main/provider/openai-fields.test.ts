import { describe, expect, it } from "vitest";
import { AIProviders, DEFAULT_OPENAI_BASE_URL } from "../../common/provider/ai-models";
import { isThinkingDisabled, takesReasoningEffort } from "../../common/provider/reasoning-effort";
import { buildOpenAIModelOptions, COMPATIBLE_PROVIDER_NAME } from "./openai-fields";

const GATEWAY = "https://gateway.example.com/v1";

describe("buildOpenAIModelOptions", () => {
  it("sends a model of another base URL to the OpenAI-compatible provider", () => {
    expect(buildOpenAIModelOptions({ modelName: "gpt-4.1", baseUrl: GATEWAY })).toEqual({
      api: "compatible",
      temperature: 0,
      providerOptions: { [COMPATIBLE_PROVIDER_NAME]: {} },
    });
  });

  it("sends every model of the OpenAI API to Responses, with the reasoning only of one that reasons", () => {
    const baseUrl = `${DEFAULT_OPENAI_BASE_URL}/`;
    expect(buildOpenAIModelOptions({ modelName: "gpt-4.1", baseUrl, reasoningEffort: "high" })).toEqual({
      api: "responses",
      temperature: 0,
      providerOptions: { openai: { store: false } },
    });
    expect(buildOpenAIModelOptions({ modelName: "gpt-5.5", baseUrl, reasoningEffort: "high" })).toEqual({
      api: "responses",
      reasoning: "high",
      providerOptions: { openai: { store: false, include: ["reasoning.encrypted_content"], forceReasoning: true } },
    });
  });

  it("sends no temperature to Claude, which refuses it", () => {
    expect(buildOpenAIModelOptions({ modelName: "claude-opus-5-6", baseUrl: GATEWAY })).toEqual({
      api: "compatible",
      providerOptions: { [COMPATIBLE_PROVIDER_NAME]: {} },
    });
  });

  it("sends the reasoning effort only to a model that takes one", () => {
    const reasoningOf = (modelName: string, reasoningEffort: string) =>
      buildOpenAIModelOptions({ modelName, baseUrl: GATEWAY, reasoningEffort }).reasoning;
    expect(reasoningOf("qwen3:8b", "high")).toBe("high");
    expect(reasoningOf("gpt-5.5", "xhigh")).toBe("xhigh");
    expect(reasoningOf("gpt-4.1", "high")).toBeUndefined();
    expect(reasoningOf("gpt-5.5", "")).toBeUndefined();
    expect(reasoningOf("gpt-5.5", "unknown")).toBeUndefined();
  });

  it.each(["gpt-6-astra", "gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-luna", "gpt-5.6-cyber"])(
    "sends %s through the Responses API, at any base URL, without storing it",
    (modelName) => {
      for (const baseUrl of [DEFAULT_OPENAI_BASE_URL, GATEWAY]) {
        const options = buildOpenAIModelOptions({ modelName, baseUrl, reasoningEffort: "medium" });
        expect(options).toEqual({
          api: "responses",
          reasoning: "medium",
          providerOptions: { openai: { store: false, include: ["reasoning.encrypted_content"], forceReasoning: true } },
        });
      }
    },
  );

  it.each(["gpt-5.5", "gpt-5.4-mini", "gpt-4.1", "deepseek-v4-pro"])("leaves %s on Chat Completions", (modelName) => {
    expect(buildOpenAIModelOptions({ modelName, baseUrl: GATEWAY }).api).toBe("compatible");
  });

  it.each(["deepseek-v4-pro", "qwen3:8b", "gemma4:12b"])(
    "disables the thinking of %s in both ways that endpoints know, whatever the effort",
    (modelName) => {
      const options = buildOpenAIModelOptions({
        modelName,
        baseUrl: GATEWAY,
        reasoningEffort: "high",
        disableThinking: true,
      });
      expect(options.reasoning).toBe("none");
      expect(options.providerOptions).toEqual({ [COMPATIBLE_PROVIDER_NAME]: { thinking: { type: "disabled" } } });
    },
  );

  it("does not turn off the reasoning of a model of OpenAI, some of which refuse it", () => {
    for (const modelName of ["gpt-4.1", "gpt-5"]) {
      expect(buildOpenAIModelOptions({ modelName, baseUrl: GATEWAY, disableThinking: true }).reasoning).toBeUndefined();
    }
    expect(
      buildOpenAIModelOptions({
        modelName: "gpt-5.5",
        baseUrl: DEFAULT_OPENAI_BASE_URL,
        reasoningEffort: "low",
        disableThinking: true,
      }),
    ).toMatchObject({ reasoning: "low", providerOptions: { openai: { store: false } } });
  });

  // The chat tells the user what it finds there.
  it.each(["gpt-4.1", "gpt-5.5", "gpt-6-luna", "deepseek-v4-pro", "qwen3:8b", "llama3.2:3b"])(
    "sends %s the effort that the chat shows",
    (name) => {
      const model = { provider: AIProviders.OPEN_AI, name };
      for (const baseUrl of [DEFAULT_OPENAI_BASE_URL, GATEWAY]) {
        for (const disableThinking of [false, true]) {
          const preferences = { openAIBaseUrl: baseUrl, anthropicBaseUrl: "", googleBaseUrl: "", disableThinking };
          const shown = isThinkingDisabled(preferences, model)
            ? "none"
            : takesReasoningEffort(model)
              ? "high"
              : undefined;
          expect(
            buildOpenAIModelOptions({ modelName: name, baseUrl, reasoningEffort: "high", disableThinking }).reasoning,
          ).toBe(shown);
        }
      }
    },
  );
});
