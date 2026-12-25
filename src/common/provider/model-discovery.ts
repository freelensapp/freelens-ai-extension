import type { AIProviders } from "./ai-models";

/**
 * The IPC channel on which the preferences ask main for the models of a
 * provider. They are in the root frame, which has no bridge, and only main has
 * the key.
 */
export const DISCOVER_MODELS_CHANNEL = "discover-models";

export interface DiscoverModelsRequest {
  provider: AIProviders;
}

/**
 * The names of the models, or why there are none. An error is part of the answer,
 * since a handler that throws is logged by Electron as an error of the app.
 */
export type DiscoverModelsAnswer = { models: string[] } | { error: string };
