import { Common } from "@freelensapp/extensions";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { secretStore } from "../../../test/freelens-extensions";
import { OPENAI_KEY_CREDENTIAL } from "../../common/provider/openai-key";
import { PreferencesStore } from "../../common/store";
import { prepareOpenAIKey, resolveOpenAIKey } from "./openai-key";

const preferences = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

let credentials: Common.ExtensionCredentials;

beforeEach(() => {
  credentials = Common.Credentials.forExtension({} as Common.LensExtension);
  PreferencesStore.resetInstance();
  vi.stubEnv("OPENAI_API_KEY", "");
});

afterEach(() => {
  secretStore.available = true;
  vi.unstubAllEnvs();
});

describe("resolveOpenAIKey", () => {
  it("prefers OPENAI_API_KEY of main's environment, and does not touch the secret store", async () => {
    vi.stubEnv("OPENAI_API_KEY", " env-key ");
    await credentials.set(OPENAI_KEY_CREDENTIAL, "saved-key");

    expect(await resolveOpenAIKey(credentials)).toBe("env-key");
    expect(credentials.get).not.toHaveBeenCalled();
  });

  it("falls back to the saved key", async () => {
    await credentials.set(OPENAI_KEY_CREDENTIAL, " saved-key ");

    expect(await resolveOpenAIKey(credentials)).toBe("saved-key");
  });

  it("is undefined without a key, and without a secret store", async () => {
    expect(await resolveOpenAIKey(credentials)).toBeUndefined();

    secretStore.available = false;
    expect(await resolveOpenAIKey(credentials)).toBeUndefined();
  });

  it("never reads the key that an earlier version left in the preferences", async () => {
    preferences().openAIKey = "clear-text-key";

    expect(await resolveOpenAIKey(credentials)).toBeUndefined();
  });
});

describe("prepareOpenAIKey", () => {
  it("moves the key of the preferences into the credentials and empties the field, which stays in the model", async () => {
    preferences().openAIKey = " clear-text-key ";

    await prepareOpenAIKey(credentials, preferences());

    expect(await credentials.get(OPENAI_KEY_CREDENTIAL)).toBe("clear-text-key");
    expect(preferences().toJSON()).toMatchObject({ openAIKey: "", openAIKeySaved: true });
  });

  it("keeps the saved key on the next activations", async () => {
    await credentials.set(OPENAI_KEY_CREDENTIAL, "saved-key");

    await prepareOpenAIKey(credentials, preferences());

    expect(await credentials.get(OPENAI_KEY_CREDENTIAL)).toBe("saved-key");
    expect(preferences().openAIKeySaved).toBe(true);
  });

  it("corrects the flag when no key is saved any more", async () => {
    preferences().openAIKeySaved = true;

    await prepareOpenAIKey(credentials, preferences());

    expect(preferences().openAIKeySaved).toBe(false);
  });

  it("removes the key of the preferences when the system has no secret store", async () => {
    secretStore.available = false;
    preferences().openAIKey = "clear-text-key";
    preferences().openAIKeySaved = true;

    await prepareOpenAIKey(credentials, preferences());

    expect(preferences().toJSON()).toMatchObject({ openAIKey: "", openAIKeySaved: false });
  });

  it("leaves the key for the next activation when the secret store fails to save it", async () => {
    vi.mocked(credentials.set).mockRejectedValueOnce(new Error("Could not encrypt a credential"));
    preferences().openAIKey = "clear-text-key";

    await prepareOpenAIKey(credentials, preferences());
    expect(preferences().openAIKey).toBe("clear-text-key");
    expect(preferences().openAIKeySaved).toBe(false);

    await prepareOpenAIKey(credentials, preferences());
    expect(preferences().openAIKey).toBe("");
    expect(await credentials.get(OPENAI_KEY_CREDENTIAL)).toBe("clear-text-key");
  });
});
