// Pure builder for how the selected model is called: which API of which AI SDK
// provider, and the call settings. Separated from `model-provider.ts` so the
// option-building logic (API choice, reasoning-effort vs temperature
// heuristic, Responses options) can be unit-tested without the MobX store or a
// real client.

import {
  acceptsReasoningEffort,
  isOpenAIModel,
  isReasoningModel,
  type OpenAIModelApi,
  openAIModelApi,
  supportsTemperature,
} from "../../common/provider/model-capabilities";
import { toReasoningEffort } from "../../common/provider/reasoning-effort";

import type { JSONObject, LanguageModelV4CallOptions } from "@ai-sdk/provider";

// The name the OpenAI-compatible provider is created with. Its provider options
// are read under this name, and every key of them that is not one of its own
// options goes into the request body as it is.
export const COMPATIBLE_PROVIDER_NAME = "openaiCompatible";

type Reasoning = LanguageModelV4CallOptions["reasoning"];

export interface OpenAIModelOptionsInput {
  // Model id sent to the endpoint (e.g. "gpt-6.1-sol").
  modelName: string;
  // Base URL of the OpenAI-compatible endpoint (e.g. https://api.openai.com/v1).
  baseUrl: string;
  // One of `REASONING_EFFORTS`, or empty for the default of the model.
  reasoningEffort?: string;
  // When true, request the upstream to disable its "thinking" mode. Some
  // providers (e.g. DeepSeek via LiteLLM) expose a thinking mode that rejects
  // tool calls. User-controlled because it is provider-specific.
  disableThinking?: boolean;
}

export interface OpenAIModelOptions {
  api: OpenAIModelApi;
  // The default call settings of the model, applied by a middleware.
  temperature?: number;
  reasoning?: Reasoning;
  providerOptions: Record<string, JSONObject>;
}

export const buildOpenAIModelOptions = ({
  modelName,
  baseUrl,
  reasoningEffort,
  disableThinking,
}: OpenAIModelOptionsInput): OpenAIModelOptions => {
  // The conversation is kept in the extension's store and re-sent with every
  // request, as on Chat Completions, so nothing is stored by OpenAI
  // (`store: false`, which also keeps item ids out of the request), and the
  // reasoning of a tool loop is replayed from its encrypted content, which a model
  // that does not reason refuses to include. Function tools are sent non-strict,
  // the AI SDK's default for a tool without `strict`, and keep their optional
  // arguments.
  const api = openAIModelApi(modelName, baseUrl);

  const options: JSONObject = {};
  if (api === "responses") {
    options.store = false;
    if (isReasoningModel(modelName)) {
      options.include = ["reasoning.encrypted_content"];
      // The AI SDK drops the effort of a model it does not know by name, such as
      // the `openai/gpt-6.1-sol` of a gateway.
      options.forceReasoning = true;
    }
  }

  let reasoning: Reasoning;
  if (disableThinking && api === "compatible") {
    // An option the OpenAI-compatible provider does not know goes into the request
    // body verbatim. DeepSeek and LiteLLM read `thinking`, Ollama reads
    // `reasoning_effort`, which some models of OpenAI refuse as `none`.
    options.thinking = { type: "disabled" };
    if (!isOpenAIModel(modelName)) {
      reasoning = "none";
    }
  }
  if (!reasoning && acceptsReasoningEffort(modelName)) {
    reasoning = toReasoningEffort(reasoningEffort);
  }

  return {
    api,
    ...(supportsTemperature(modelName) ? { temperature: 0 } : {}),
    ...(reasoning ? { reasoning } : {}),
    providerOptions: { [api === "compatible" ? COMPATIBLE_PROVIDER_NAME : "openai"]: options },
  };
};
