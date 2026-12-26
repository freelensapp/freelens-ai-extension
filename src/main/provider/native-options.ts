// Pure builders for how the models of Anthropic and Google are called through
// their own APIs, unit-tested without the store or a client. Neither sets a
// temperature: current Claude models refuse one, and Google advises to keep the
// default of Gemini.

import { AIProviders } from "../../common/provider/ai-models";
import { bindsThinkingToHistory, lacksAdaptiveThinking, showsThoughts } from "../../common/provider/model-capabilities";
import { takesReasoningEffort, toReasoningEffort } from "../../common/provider/reasoning-effort";

import type { JSONObject, LanguageModelV4CallOptions, LanguageModelV4Prompt } from "@ai-sdk/provider";
import type { LanguageModelMiddleware } from "ai";

export interface NativeModelOptions {
  reasoning?: LanguageModelV4CallOptions["reasoning"];
  providerOptions: Record<string, JSONObject>;
}

const reasoningOf = (provider: AIProviders, name: string, effort?: string): Pick<NativeModelOptions, "reasoning"> => {
  const reasoning = takesReasoningEffort({ provider, name }) ? toReasoningEffort(effort) : undefined;
  return reasoning ? { reasoning } : {};
};

export const buildAnthropicModelOptions = (modelName: string, reasoningEffort?: string): NativeModelOptions => {
  const options: JSONObject = {
    // Unlike the other providers, Anthropic caches nothing unless it is asked to:
    // the tools, the instructions and the conversation up to the last message.
    cacheControl: { type: "ephemeral" },
  };
  if (!lacksAdaptiveThinking(modelName)) {
    options.thinking = {
      type: "adaptive",
      // Without it the thinking comes back empty.
      display: "summarized",
      // The start of the conversation changes: old turns are dropped
      // (`trimHistory`), and the preferences change the instructions. Without this
      // the API refuses the thinking that was made before such a change.
      ...(bindsThinkingToHistory(modelName) ? { blockBinding: { prefixMismatchBehavior: "drop_block" } } : {}),
    };
  }
  return { ...reasoningOf(AIProviders.ANTHROPIC, modelName, reasoningEffort), providerOptions: { anthropic: options } };
};

export const buildGoogleModelOptions = (modelName: string, reasoningEffort?: string): NativeModelOptions => ({
  ...reasoningOf(AIProviders.GOOGLE, modelName, reasoningEffort),
  providerOptions: { google: showsThoughts(modelName) ? { thinkingConfig: { includeThoughts: true } } : {} },
});

// Anthropic takes only these characters in the id of a tool call, and a
// conversation can have calls of another provider, such as `functions.name:0`.
const withAnthropicToolCallIds = (prompt: LanguageModelV4Prompt): LanguageModelV4Prompt =>
  prompt.map((message) =>
    message.role === "assistant" || message.role === "tool"
      ? ({
          ...message,
          content: message.content.map((part) =>
            "toolCallId" in part ? { ...part, toolCallId: part.toolCallId.replace(/[^\w-]/g, "_") } : part,
          ),
        } as typeof message)
      : message,
  );

export const anthropicToolCallIdMiddleware: LanguageModelMiddleware = {
  specificationVersion: "v4",
  transformParams: async ({ params }) => ({ ...params, prompt: withAnthropicToolCallIds(params.prompt) }),
};
