// How many tokens the model behind the base URL of the user takes. The public price
// list knows the models of the providers, but a local model has the context that it
// was loaded with, often a small part of what it could have, and its server may cut
// what does not fit without an error.

import { AIProviders, DEFAULT_OPENAI_BASE_URL, providerBaseUrl } from "../../common/provider/ai-models";

import type { Main } from "@freelensapp/extensions";

import type { PreferencesStore } from "../../common/store";

type HostFetch = typeof Main.Util.fetch;

// The server is a local one, or has no such route. Not for the load of a model.
const TIMEOUT_MS = 2000;

interface LoadedInstance {
  id?: unknown;
  config?: { context_length?: unknown } | null;
}

interface OllamaModel {
  name?: unknown;
  context_length?: unknown;
  details?: { format?: unknown } | null;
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

/**
 * The context that Ollama has loaded the model with; none for a model that is not loaded.
 * Its engine for GGUF models cuts a longer prompt without an error. The one for MLX, which
 * it prefers on a Mac, takes the whole prompt, whatever size is told, so that one is none.
 */
export const parseOllamaContext = (json: unknown, model: string): number | undefined => {
  const models = (json as { models?: unknown } | null)?.models;
  if (!Array.isArray(models)) {
    return undefined;
  }
  // A name without a tag means the latest one.
  const names = [model, `${model}:latest`];
  const loaded = (models as (OllamaModel | null)[]).find((entry) => names.includes(String(entry?.name)));
  const size = loaded?.details?.format === "gguf" ? loaded.context_length : undefined;
  return typeof size === "number" && size > 0 ? size : undefined;
};

export interface ContextSizeOptions {
  preferences: PreferencesStore;
  getApiKey: () => Promise<string | undefined>;
  fetch: HostFetch;
  // Set by a run, whose next request would load the model anyway: Ollama loads it now,
  // so that its first request is not cut either. Aborts with the run.
  load?: { signal?: AbortSignal };
}

/** The size that the user set, else the one that LM Studio or Ollama tells, else `undefined`. */
export const resolveContextSize = async ({
  preferences,
  getApiKey,
  fetch,
  load,
}: ContextSizeOptions): Promise<number | undefined> => {
  const { selection, openAIContextSize } = preferences;
  const baseUrl = providerBaseUrl(preferences, AIProviders.OPEN_AI).replace(/\/+$/, "");
  if (selection?.provider !== AIProviders.OPEN_AI || baseUrl === DEFAULT_OPENAI_BASE_URL) {
    return undefined;
  }
  if (openAIContextSize > 0) {
    return openAIContextSize;
  }
  const { name } = selection;
  const root = baseUrl.replace(/\/v1$/, "");
  const apiKey = await getApiKey().catch(() => undefined);
  const headers: Record<string, string> = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
  const ask = async (path: string, init: RequestInit = {}): Promise<unknown> => {
    try {
      const response = await fetch(`${root}${path}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
      return response.ok ? await response.json() : undefined;
    } catch {
      return undefined;
    }
  };
  const hasModels = (json: unknown) => Array.isArray((json as { models?: unknown } | undefined)?.models);

  const ofLmStudio = await ask("/api/v1/models");
  if (hasModels(ofLmStudio)) {
    return parseLoadedContext(ofLmStudio, name);
  }
  const ofOllama = await ask("/api/ps");
  const size = parseOllamaContext(ofOllama, name);
  if (size !== undefined || !load || !hasModels(ofOllama)) {
    return size;
  }
  // A request without a prompt only loads the model.
  await ask("/api/generate", {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ model: name }),
    signal: load.signal,
  });
  return parseOllamaContext(await ask("/api/ps"), name);
};
