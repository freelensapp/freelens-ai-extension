// The models that a provider offers to the key of the user, asked for when the
// preferences open the list. Each of the three APIs has a request for it, and so
// have the gateways and servers that speak one of them, such as LiteLLM and Ollama.

import { Main } from "@freelensapp/extensions";
import { AIProviders, PROVIDERS, providerBaseUrl } from "../../common/provider/ai-models";
import { isChatModel } from "../../common/provider/model-capabilities";
import {
  DISCOVER_MODELS_CHANNEL,
  type DiscoverModelsAnswer,
  type DiscoverModelsRequest,
} from "../../common/provider/model-discovery";
import { type KeyCredentials, resolveApiKey } from "./api-keys";

import type { PreferencesStore } from "../../common/store";

const TIMEOUT_MS = 10_000;

interface ListRequest {
  // After the base URL. The page size is the largest one: the lists of Anthropic
  // and Google are cut into pages, far shorter by default.
  path: string;
  headers: Record<string, string>;
}

const listRequest = (provider: AIProviders, apiKey: string): ListRequest => {
  switch (provider) {
    case AIProviders.ANTHROPIC:
      return {
        path: "/models?limit=1000",
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      };
    case AIProviders.GOOGLE:
      return { path: "/models?pageSize=1000", headers: { "x-goog-api-key": apiKey } };
    case AIProviders.OPEN_AI:
      return { path: "/models", headers: { authorization: `Bearer ${apiKey}` } };
  }
};

interface ListedModel {
  // OpenAI and Anthropic.
  id?: unknown;
  // Google, as `models/<name>`.
  name?: unknown;
  supportedGenerationMethods?: unknown;
}

/** The names of the chat models of an answer, sorted. */
export const parseModelNames = (json: unknown): string[] => {
  const { data, models } = (json ?? {}) as { data?: unknown; models?: unknown };
  const listed = [data, models].find(Array.isArray) as (ListedModel | null)[] | undefined;
  if (!listed) {
    throw new Error("The answer has no list of models.");
  }
  const names = listed.flatMap((model) => {
    const methods = model?.supportedGenerationMethods;
    if (Array.isArray(methods) && !methods.includes("generateContent")) {
      return [];
    }
    const name = model?.id ?? model?.name;
    return typeof name === "string" && name ? [name.replace(/^models\//, "")] : [];
  });
  return [...new Set(names)].filter(isChatModel).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
};

// The preferences go on after the text with a sentence of their own.
const sentence = (text: string): string => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

// What the provider says about a refused request, else its status.
const refusal = async (response: { status: number; json(): Promise<unknown> }): Promise<string> => {
  const body = (await response.json().catch(() => undefined)) as { error?: { message?: unknown } } | undefined;
  const message = body?.error?.message;
  return typeof message === "string" && message
    ? sentence(message)
    : `The endpoint answered with the status ${response.status}.`;
};

export const discoverModels = async (
  credentials: KeyCredentials,
  preferencesStore: PreferencesStore,
  provider: AIProviders,
): Promise<DiscoverModelsAnswer> => {
  try {
    if (!PROVIDERS[provider]) {
      return { error: `Unsupported provider: ${provider}` };
    }
    const apiKey = await resolveApiKey(credentials, provider);
    if (!apiKey) {
      return { error: "No API key is set." };
    }
    const { path, headers } = listRequest(provider, apiKey);
    const url = `${providerBaseUrl(preferencesStore, provider).replace(/\/+$/, "")}${path}`;
    const response = await Main.Util.fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) {
      return { error: await refusal(response) };
    }
    return { models: parseModelNames(await response.json()) };
  } catch (error) {
    return { error: sentence(error instanceof Error ? error.message : String(error)) };
  }
};

/**
 * Answers the preferences with the names of the models only. The host removes the
 * handler when the extension is deactivated.
 */
export class ModelDiscoveryIpc extends Main.Ipc {
  serve(credentials: KeyCredentials, preferencesStore: PreferencesStore): void {
    this.handle(DISCOVER_MODELS_CHANNEL, (_event: unknown, { provider }: DiscoverModelsRequest) =>
      discoverModels(credentials, preferencesStore, provider),
    );
  }
}
