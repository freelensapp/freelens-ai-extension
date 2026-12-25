import { Common } from "@freelensapp/extensions";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { secretStore } from "../../../test/freelens-extensions";
import { AIProviders, PROVIDERS } from "../../common/provider/ai-models";
import { PreferencesStore } from "../../common/store";
import { environmentKeyVariables, prepareApiKeys, resolveApiKey } from "./api-keys";

const { OPEN_AI, ANTHROPIC, GOOGLE } = AIProviders;
const OPENAI_KEY_CREDENTIAL = PROVIDERS[OPEN_AI].credential;

const preferences = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

let credentials: Common.ExtensionCredentials;

beforeEach(() => {
  credentials = Common.Credentials.forExtension({} as Common.LensExtension);
  PreferencesStore.resetInstance();
  for (const variable of Object.values(PROVIDERS).flatMap(({ environment }) => environment)) {
    vi.stubEnv(variable, "");
  }
});

afterEach(() => {
  secretStore.available = true;
  vi.unstubAllEnvs();
});

describe("resolveApiKey", () => {
  it("prefers OPENAI_API_KEY of main's environment, and does not touch the secret store", async () => {
    vi.stubEnv("OPENAI_API_KEY", " env-key ");
    await credentials.set(OPENAI_KEY_CREDENTIAL, "saved-key");

    expect(await resolveApiKey(credentials, OPEN_AI)).toBe("env-key");
    expect(credentials.get).not.toHaveBeenCalled();
  });

  it("falls back to the saved key", async () => {
    await credentials.set(OPENAI_KEY_CREDENTIAL, " saved-key ");

    expect(await resolveApiKey(credentials, OPEN_AI)).toBe("saved-key");
  });

  it("is undefined without a key, and without a secret store", async () => {
    expect(await resolveApiKey(credentials, OPEN_AI)).toBeUndefined();

    secretStore.available = false;
    expect(await resolveApiKey(credentials, OPEN_AI)).toBeUndefined();
  });

  it("keeps the keys of the providers apart", async () => {
    await credentials.set(PROVIDERS[ANTHROPIC].credential, "anthropic-key");
    vi.stubEnv("GOOGLE_API_KEY", "google-key");

    expect(await resolveApiKey(credentials, ANTHROPIC)).toBe("anthropic-key");
    expect(await resolveApiKey(credentials, GOOGLE)).toBe("google-key");
    expect(await resolveApiKey(credentials, OPEN_AI)).toBeUndefined();
    expect(environmentKeyVariables()).toEqual({ [GOOGLE]: "GOOGLE_API_KEY" });

    vi.stubEnv("GEMINI_API_KEY", "gemini-key");
    expect(await resolveApiKey(credentials, GOOGLE)).toBe("gemini-key");
    expect(environmentKeyVariables()).toEqual({ [GOOGLE]: "GEMINI_API_KEY" });
  });

  it("never reads the key that an earlier version left in the preferences", async () => {
    preferences().openAIKey = "clear-text-key";

    expect(await resolveApiKey(credentials, OPEN_AI)).toBeUndefined();
  });
});

describe("prepareApiKeys", () => {
  it("moves the key of the preferences into the credentials and empties the field, which stays in the model", async () => {
    preferences().openAIKey = " clear-text-key ";

    await prepareApiKeys(credentials, preferences());

    expect(await credentials.get(OPENAI_KEY_CREDENTIAL)).toBe("clear-text-key");
    expect(preferences().toJSON()).toMatchObject({ openAIKey: "", savedKeys: [OPEN_AI] });
  });

  it("keeps the saved key on the next activations", async () => {
    await credentials.set(OPENAI_KEY_CREDENTIAL, "saved-key");

    await prepareApiKeys(credentials, preferences());

    expect(await credentials.get(OPENAI_KEY_CREDENTIAL)).toBe("saved-key");
    expect(preferences().toJSON().savedKeys).toEqual([OPEN_AI]);
  });

  it("corrects the flag when no key is saved any more", async () => {
    preferences().savedKeys = [OPEN_AI, GOOGLE];

    await prepareApiKeys(credentials, preferences());

    expect(preferences().toJSON().savedKeys).toEqual([]);
  });

  it("removes the key of the preferences when the system has no secret store", async () => {
    secretStore.available = false;
    preferences().openAIKey = "clear-text-key";
    preferences().savedKeys = [OPEN_AI, GOOGLE];

    await prepareApiKeys(credentials, preferences());

    expect(preferences().toJSON()).toMatchObject({ openAIKey: "", savedKeys: [] });
  });

  it("leaves the key for the next activation when the secret store fails to save it", async () => {
    vi.mocked(credentials.set).mockRejectedValueOnce(new Error("Could not encrypt a credential"));
    preferences().openAIKey = "clear-text-key";

    await prepareApiKeys(credentials, preferences());
    expect(preferences().openAIKey).toBe("clear-text-key");
    expect(preferences().toJSON().savedKeys).toEqual([]);

    await prepareApiKeys(credentials, preferences());
    expect(preferences().openAIKey).toBe("");
    expect(await credentials.get(OPENAI_KEY_CREDENTIAL)).toBe("clear-text-key");
  });
});
