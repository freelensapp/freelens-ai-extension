// The API keys of the providers in main: read for every model, and the one of
// OpenAI moved out of the preferences file that an earlier version kept it in.

import { AIProviders, PROVIDERS } from "../../common/provider/ai-models";
import useLog from "../utils/logger";

import type { Common } from "@freelensapp/extensions";

import type { PreferencesStore } from "../../common/store";

/** What the keys need of the extension's `Common.Credentials`. */
export type KeyCredentials = Pick<Common.ExtensionCredentials, "isAvailable" | "get" | "set" | "keys">;

const environmentKey = (provider: AIProviders): { variable: string; key: string } | undefined => {
  for (const variable of PROVIDERS[provider].environment) {
    const key = process.env[variable]?.trim();
    if (key) {
      return { variable, key };
    }
  }
  return undefined;
};

/** The environment variable of main that has the API key, of each provider that has one. */
export const environmentKeyVariables = (): Partial<Record<AIProviders, string>> =>
  Object.fromEntries(
    Object.values(AIProviders).flatMap((provider) => {
      const found = environmentKey(provider);
      return found ? [[provider, found.variable]] : [];
    }),
  );

/**
 * The API key of a provider: the one of main's environment, else the one saved in
 * the preferences, which the host keeps encrypted. Read per model, so a key
 * changed in the preferences applies to the next request. It never leaves main.
 */
export const resolveApiKey = async (
  credentials: KeyCredentials,
  provider: AIProviders,
): Promise<string | undefined> => {
  const fromEnvironment = environmentKey(provider);
  if (fromEnvironment) {
    return fromEnvironment.key;
  }
  // Without a secret store every other method rejects, and there is no key.
  if (!(await credentials.isAvailable())) {
    return undefined;
  }
  return (await credentials.get(PROVIDERS[provider].credential))?.trim() || undefined;
};

/**
 * Moves the OpenAI key that an earlier version saved in the preferences file into
 * the credentials, and tells the renderer through the store which providers have a
 * saved key.
 *
 * Without a secret store the key of the file is dropped: it is never kept in
 * clear text. When the secret store is there and fails, as when the user
 * refuses the access to the Keychain, the file keeps the key for the next
 * activation, since dropping it would lose it for good.
 */
export const prepareApiKeys = async (credentials: KeyCredentials, preferencesStore: PreferencesStore) => {
  const { log } = useLog("apiKeys");

  try {
    if (!(await credentials.isAvailable())) {
      if (preferencesStore.openAIKey) {
        log.warn("The system has no secret store: the API key saved in clear text is removed from the preferences.");
        preferencesStore.openAIKey = "";
      }
      preferencesStore.savedKeys = [];
      return;
    }

    const legacyKey = preferencesStore.openAIKey.trim();
    if (legacyKey) {
      await credentials.set(PROVIDERS[AIProviders.OPEN_AI].credential, legacyKey);
      log.info("The API key of the preferences is now kept encrypted.");
    }
    preferencesStore.openAIKey = "";
    const saved = await credentials.keys();
    preferencesStore.savedKeys = Object.values(AIProviders).filter((provider) =>
      saved.includes(PROVIDERS[provider].credential),
    );
  } catch (error) {
    log.error("Could not read or save the API key: ", error);
  }
};
