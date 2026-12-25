// Whether the agent is configured enough to start a chat. Kept free of any host
// (`@freelensapp/extensions`) or MobX dependency so it can be unit-tested in
// isolation. The chat and AI Explain both ask here, so that they agree on what
// "configured" means (issue #97).

import { type AIProviders, type CustomModel } from "./ai-models";

// What the preferences store tells. It never has a key, only which providers have
// one: main sets both lists, and the preferences page the one of the saved keys.
export interface ReadinessPreferences {
  selection: CustomModel | undefined;
  savedKeys: AIProviders[];
  environmentKeys: Partial<Record<AIProviders, string>>;
}

/** Whether there is a model, and an API key of its provider, saved or in main's environment. */
export const isAgentConfigured = ({ selection, savedKeys, environmentKeys }: ReadinessPreferences): boolean =>
  selection !== undefined &&
  (savedKeys.includes(selection.provider) || environmentKeys[selection.provider] !== undefined);
