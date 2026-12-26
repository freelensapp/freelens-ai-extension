// How many tokens the model behind the base URL of the user takes. The public price
// list knows the models of the providers, but a local model has the context that it
// was loaded with, often a small part of what it could have, and its server may cut
// what does not fit without an error.

import { AIProviders, DEFAULT_OPENAI_BASE_URL, providerBaseUrl } from "../../common/provider/ai-models";

import type { Main } from "@freelensapp/extensions";

import type { PreferencesStore } from "../../common/store";

type HostFetch = typeof Main.Util.fetch;

// The server is a local one, or has no such route.
const TIMEOUT_MS = 2000;

interface LoadedInstance {
  id?: unknown;
  config?: { context_length?: unknown } | null;
}

/** The context that LM Studio has loaded the model with; none for a model that is not loaded. */
export const parseLoadedContext = (json: unknown, model: string): number | undefined => {
  const models = (json as { models?: unknown } | null)?.models;
  if (!Array.isArray(models)) {
    return undefined;
  }
  const entries = models as ({ key?: unknown; loaded_instances?: LoadedInstance[] } | null)[];
  const instances = entries.flatMap((entry) => (Array.isArray(entry?.loaded_instances) ? entry.loaded_instances : []));
  const ofKey = entries.find((entry) => entry?.key === model)?.loaded_instances;
  const instance = instances.find(({ id }) => id === model) ?? (Array.isArray(ofKey) ? ofKey[0] : undefined);
  const size = instance?.config?.context_length;
  return typeof size === "number" && size > 0 ? size : undefined;
};

export interface ContextSizeOptions {
  preferences: PreferencesStore;
  getApiKey: () => Promise<string | undefined>;
  fetch: HostFetch;
}

/** The size that the user set, else the one that LM Studio tells, else `undefined`. */
export const resolveContextSize = async ({
  preferences,
  getApiKey,
  fetch,
}: ContextSizeOptions): Promise<number | undefined> => {
  const { selection, openAIContextSize } = preferences;
  const baseUrl = providerBaseUrl(preferences, AIProviders.OPEN_AI).replace(/\/+$/, "");
  if (selection?.provider !== AIProviders.OPEN_AI || baseUrl === DEFAULT_OPENAI_BASE_URL) {
    return undefined;
  }
  if (openAIContextSize > 0) {
    return openAIContextSize;
  }
  try {
    const apiKey = await getApiKey();
    const response = await fetch(`${baseUrl.replace(/\/v1$/, "")}/api/v1/models`, {
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return response.ok ? parseLoadedContext(await response.json(), selection.name) : undefined;
  } catch {
    return undefined;
  }
};
