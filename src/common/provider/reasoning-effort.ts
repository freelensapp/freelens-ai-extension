// Which effort the selected model gets. The chat shows it and main sends it, so both
// ask here.

import { AIProviders, type CustomModel, type ProviderInfo, providerBaseUrl } from "./ai-models";
import { acceptsReasoningEffort, isOpenAIModel, openAIModelApi, showsThoughts } from "./model-capabilities";

// Values of the `reasoning` setting of the AI SDK, which each of its providers
// translates for its models.
export const REASONING_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

/** The effort of a saved value, undefined for the default of the model. */
export const toReasoningEffort = (value: string | undefined): ReasoningEffort | undefined =>
  REASONING_EFFORTS.find((effort) => effort === value);

/** Whether the model gets the effort at all: one that does not think refuses it. */
export const takesReasoningEffort = ({ provider, name }: CustomModel): boolean => {
  switch (provider) {
    case AIProviders.ANTHROPIC:
      return true;
    case AIProviders.GOOGLE:
      return showsThoughts(name);
    default:
      return acceptsReasoningEffort(name);
  }
};

export interface ThinkingPreferences extends Record<ProviderInfo["baseUrlPreference"], string> {
  disableThinking: boolean;
}

/** Whether "Disable thinking mode" of the preferences takes the place of the effort. */
export const isThinkingDisabled = (preferences: ThinkingPreferences, { provider, name }: CustomModel): boolean =>
  preferences.disableThinking &&
  provider === AIProviders.OPEN_AI &&
  openAIModelApi(name, providerBaseUrl(preferences, provider)) === "compatible" &&
  !isOpenAIModel(name);
