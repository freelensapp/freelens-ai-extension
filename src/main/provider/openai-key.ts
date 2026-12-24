// The OpenAI API key in main: read for every model, and moved out of the
// preferences file that an earlier version kept it in.

import { OPENAI_KEY_CREDENTIAL } from "../../common/provider/openai-key";
import useLog from "../utils/logger";

import type { Common } from "@freelensapp/extensions";

import type { PreferencesStore } from "../../common/store";

/** What the key needs of the extension's `Common.Credentials`. */
export type KeyCredentials = Pick<Common.ExtensionCredentials, "isAvailable" | "get" | "set" | "keys">;

/** OPENAI_API_KEY of main's environment. */
export const environmentOpenAIKey = (): string | undefined => process.env.OPENAI_API_KEY?.trim() || undefined;

/**
 * The OpenAI API key: OPENAI_API_KEY of main's environment, else the one saved
 * in the preferences, which the host keeps encrypted. Read per model, so a key
 * changed in the preferences applies to the next request. It never leaves main.
 */
export const resolveOpenAIKey = async (credentials: KeyCredentials): Promise<string | undefined> => {
  const fromEnvironment = environmentOpenAIKey();
  if (fromEnvironment) {
    return fromEnvironment;
  }
  // Without a secret store every other method rejects, and there is no key.
  if (!(await credentials.isAvailable())) {
    return undefined;
  }
  return (await credentials.get(OPENAI_KEY_CREDENTIAL))?.trim() || undefined;
};

/**
 * Moves the key that an earlier version saved in the preferences file into the
 * credentials, and tells the renderer through the store whether a key is saved.
 *
 * Without a secret store the key of the file is dropped: it is never kept in
 * clear text. When the secret store is there and fails, as when the user
 * refuses the access to the Keychain, the file keeps the key for the next
 * activation, since dropping it would lose it for good.
 */
export const prepareOpenAIKey = async (credentials: KeyCredentials, preferencesStore: PreferencesStore) => {
  const { log } = useLog("openAIKey");

  try {
    if (!(await credentials.isAvailable())) {
      if (preferencesStore.openAIKey) {
        log.warn("The system has no secret store: the API key saved in clear text is removed from the preferences.");
        preferencesStore.openAIKey = "";
      }
      preferencesStore.openAIKeySaved = false;
      return;
    }

    const legacyKey = preferencesStore.openAIKey.trim();
    if (legacyKey) {
      await credentials.set(OPENAI_KEY_CREDENTIAL, legacyKey);
      log.info("The API key of the preferences is now kept encrypted.");
    }
    preferencesStore.openAIKey = "";
    preferencesStore.openAIKeySaved = (await credentials.keys()).includes(OPENAI_KEY_CREDENTIAL);
  } catch (error) {
    log.error("Could not read or save the API key: ", error);
  }
};
