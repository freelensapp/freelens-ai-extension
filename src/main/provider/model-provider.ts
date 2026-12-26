import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { Main } from "@freelensapp/extensions";
import { defaultSettingsMiddleware, type LanguageModel, type LanguageModelMiddleware, wrapLanguageModel } from "ai";
import { AIProviders, PROVIDERS, providerBaseUrl } from "../../common/provider/ai-models";
import { emitsDsmlToolCalls } from "../../common/provider/model-capabilities";
import { PreferencesStore } from "../../common/store";
import { type KeyCredentials, resolveApiKey } from "./api-keys";
import { dsmlToolCallMiddleware } from "./dsml-middleware";
import { anthropicToolCallIdMiddleware, buildAnthropicModelOptions, buildGoogleModelOptions } from "./native-options";
import { buildOpenAIModelOptions, COMPATIBLE_PROVIDER_NAME } from "./openai-fields";

// Read at call time: the namespace is the host's, and exists only once the
// extension is loaded.
const hostFetch: typeof globalThis.fetch = (input, init) => Main.Util.fetch(input, init);

export const useModelProvider = (credentials: KeyCredentials) => {
  const preferencesStore = PreferencesStore.getInstanceOrCreate<PreferencesStore>();

  /**
   * The selected model as a `LanguageModel` of the AI SDK, with its default
   * call settings (temperature, reasoning, provider options) applied by a middleware, so
   * every caller (the agents, Explain, compaction) sends the same request.
   */
  const getModel = async (): Promise<LanguageModel> => {
    const { selection, openAIReasoningEffort: reasoningEffort } = preferencesStore;

    // Guard the empty-list / no-selection case: the chat UI offers a
    // "Configure agent" button instead of a dropdown when no
    // model is available, but bail out clearly if we are still reached.
    if (!selection) {
      throw new Error("No model selected. Add a model in the extension preferences.");
    }

    const { provider, name: modelName } = selection;
    // A saved list can have a provider of another version of the extension.
    if (!PROVIDERS[provider]) {
      throw new Error(`Unsupported provider: ${provider}`);
    }

    const apiKey = await resolveApiKey(credentials, provider);
    if (!apiKey) {
      const { label, environment } = PROVIDERS[provider];
      throw new Error(
        `No API key of ${label} configured. Set it in the extension preferences or in ${environment[0]}.`,
      );
    }
    // Always given to the provider, which reads a variable of the environment otherwise.
    const baseURL = providerBaseUrl(preferencesStore, provider);
    const settings = { baseURL, apiKey, fetch: hostFetch };

    switch (provider) {
      case AIProviders.ANTHROPIC:
        return wrapLanguageModel({
          model: createAnthropic(settings)(modelName),
          middleware: [
            defaultSettingsMiddleware({ settings: buildAnthropicModelOptions(modelName, reasoningEffort) }),
            anthropicToolCallIdMiddleware,
          ],
        });
      case AIProviders.GOOGLE:
        return wrapLanguageModel({
          model: createGoogle(settings)(modelName),
          middleware: defaultSettingsMiddleware({ settings: buildGoogleModelOptions(modelName, reasoningEffort) }),
        });
      case AIProviders.OPEN_AI: {
        const { api, temperature, reasoning, providerOptions } = buildOpenAIModelOptions({
          modelName,
          baseUrl: baseURL,
          reasoningEffort,
          disableThinking: preferencesStore.disableThinking,
        });

        const model =
          api === "compatible"
            ? createOpenAICompatible({
                ...settings,
                name: COMPATIBLE_PROVIDER_NAME,
                // The usage of a streamed answer, which a gateway sends only
                // when it is asked for.
                includeUsage: true,
              }).chatModel(modelName)
            : createOpenAI(settings).responses(modelName);

        const middleware: LanguageModelMiddleware[] = [
          defaultSettingsMiddleware({ settings: { temperature, reasoning, providerOptions } }),
        ];
        // DeepSeek models leak their native "DSML" tool-call markup into the
        // assistant text when the endpoint has no server-side tool-call parser.
        // Recover those tool calls so the agents can run them.
        if (emitsDsmlToolCalls(modelName)) {
          middleware.push(dsmlToolCallMiddleware);
        }

        return wrapLanguageModel({ model, middleware });
      }
    }
  };

  return { getModel };
};
