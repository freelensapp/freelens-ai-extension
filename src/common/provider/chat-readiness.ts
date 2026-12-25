// Pure helpers deciding which models can be used, and whether the agent is
// configured enough to start a chat. Kept free of any host
// (`@freelensapp/extensions`) or MobX dependency so they can be unit-tested in
// isolation. The chat and AI Explain both ask here, so that they agree on what
// "configured" means (issue #97).

import { type AIProviders, type CustomModel } from "./ai-models";
import { isSameModel } from "./model-list";

// What the preferences store tells. It never has a key, only which providers have
// one: main sets both lists, and the preferences page the one of the saved keys.
export interface ReadinessPreferences {
  models: CustomModel[];
  selection: CustomModel | undefined;
  savedKeys: AIProviders[];
  environmentKeys: Partial<Record<AIProviders, string>>;
}

/** The models whose provider has an API key, saved or in main's environment. */
export const usableModels = ({ models, savedKeys, environmentKeys }: ReadinessPreferences): CustomModel[] =>
  models.filter(({ provider }) => savedKeys.includes(provider) || environmentKeys[provider] !== undefined);

/** Whether the selected model can be used. */
export const isAgentConfigured = (preferences: ReadinessPreferences): boolean => {
  const { selection } = preferences;
  return selection !== undefined && usableModels(preferences).some((model) => isSameModel(model, selection));
};
