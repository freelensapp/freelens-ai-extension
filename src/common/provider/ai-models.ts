export enum AIProviders {
  OPEN_AI = "open-ai",
  ANTHROPIC = "anthropic",
  GOOGLE = "google",
}

// A model the user can add/remove freely. `name` is the model id sent to the
// provider API (e.g. "gpt-6.1-sol"); the provider decides which client, key and
// base URL are used. The same name can be there under two providers, as Claude of
// Anthropic and of a gateway, so a model is always both. The list is open:
// model-specific behavior is decided by name heuristics (see
// model-capabilities.ts), not by a hardcoded enum.
export interface CustomModel {
  provider: AIProviders;
  name: string;
}

export interface ProviderInfo {
  label: string;
  // The key of the API key in the extension's `Common.Credentials`. The host
  // writes this name to disk in clear text, and the value encrypted.
  credential: string;
  // The environment variables of main that have the API key, the first set one wins.
  environment: readonly string[];
  // The field of the preferences with the base URL, and its default.
  baseUrlPreference: "openAIBaseUrl" | "anthropicBaseUrl" | "googleBaseUrl";
  defaultBaseUrl: string;
  // What the public price list puts before the names of the provider's models.
  priceListPrefix: string;
}

export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";

export const PROVIDERS: Record<AIProviders, ProviderInfo> = {
  [AIProviders.OPEN_AI]: {
    label: "OpenAI",
    credential: "openai-api-key",
    environment: ["OPENAI_API_KEY"],
    baseUrlPreference: "openAIBaseUrl",
    defaultBaseUrl: DEFAULT_OPENAI_BASE_URL,
    priceListPrefix: "",
  },
  [AIProviders.ANTHROPIC]: {
    label: "Anthropic",
    credential: "anthropic-api-key",
    environment: ["ANTHROPIC_API_KEY"],
    baseUrlPreference: "anthropicBaseUrl",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    priceListPrefix: "",
  },
  [AIProviders.GOOGLE]: {
    label: "Google Gemini",
    credential: "google-api-key",
    // GOOGLE_API_KEY comes last: it can be the key of another API of Google.
    environment: ["GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "GOOGLE_API_KEY"],
    baseUrlPreference: "googleBaseUrl",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    priceListPrefix: "gemini/",
  },
};

export const providerBaseUrl = (
  preferences: Record<ProviderInfo["baseUrlPreference"], string>,
  provider: AIProviders,
): string => {
  const { baseUrlPreference, defaultBaseUrl } = PROVIDERS[provider];
  return preferences[baseUrlPreference].trim() || defaultBaseUrl;
};

// The reasoning efforts the preferences offer, values of the `reasoning` setting
// of the AI SDK, which each of its providers translates for its models.
export const REASONING_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
