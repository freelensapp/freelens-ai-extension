import { Common, Main } from "@freelensapp/extensions";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AIProviders, PROVIDERS } from "../../common/provider/ai-models";
import { PreferencesStore } from "../../common/store";
import { discoverModels, parseModelNames } from "./model-discovery";

const { OPEN_AI, ANTHROPIC, GOOGLE } = AIProviders;

let credentials: Common.ExtensionCredentials;

const preferences = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();
const discover = (provider: AIProviders) => discoverModels(credentials, preferences(), provider);
const answer = (body: unknown, status = 200) =>
  vi.mocked(Main.Util.fetch).mockResolvedValue(new Response(JSON.stringify(body), { status }) as never);

beforeEach(async () => {
  for (const { environment } of Object.values(PROVIDERS)) {
    for (const variable of environment) {
      vi.stubEnv(variable, "");
    }
  }
  credentials = Common.Credentials.forExtension({} as Common.LensExtension);
  for (const provider of Object.values(AIProviders)) {
    await credentials.set(PROVIDERS[provider].credential, `${provider}-key`);
  }
  PreferencesStore.resetInstance();
  vi.mocked(Main.Util.fetch).mockReset();
});

describe("discoverModels", () => {
  it.each([
    [OPEN_AI, "https://api.openai.com/v1/models", { authorization: "Bearer open-ai-key" }],
    [
      ANTHROPIC,
      "https://api.anthropic.com/v1/models?limit=1000",
      { "x-api-key": "anthropic-key", "anthropic-version": "2023-06-01" },
    ],
    [
      GOOGLE,
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
      { "x-goog-api-key": "google-key" },
    ],
  ])("asks the API of %s with its own key", async (provider, url, headers) => {
    answer({ data: [{ id: "model-a" }] });

    expect(await discover(provider)).toEqual({ models: ["model-a"] });
    expect(vi.mocked(Main.Util.fetch).mock.calls).toEqual([[url, expect.objectContaining({ headers })]]);
  });

  it("asks the base URL of the preferences", async () => {
    preferences().openAIBaseUrl = "http://litellm.local:4000/";
    answer({ data: [] });

    expect(await discover(OPEN_AI)).toEqual({ models: [] });
    expect(vi.mocked(Main.Util.fetch).mock.lastCall?.[0]).toBe("http://litellm.local:4000/models");
  });

  it("sends nothing without a key", async () => {
    await credentials.delete(PROVIDERS[ANTHROPIC].credential);

    expect(await discover(ANTHROPIC)).toEqual({ error: "No API key is set." });
    expect(Main.Util.fetch).not.toHaveBeenCalled();
  });

  it("answers with the reason of a failure", async () => {
    answer({ error: { message: "invalid x-api-key" } }, 401);
    expect(await discover(ANTHROPIC)).toEqual({ error: "invalid x-api-key." });

    vi.mocked(Main.Util.fetch).mockResolvedValue(new Response("<html>", { status: 502 }) as never);
    expect(await discover(OPEN_AI)).toEqual({ error: "The endpoint answered with the status 502." });

    answer({ status: "ok" });
    expect(await discover(OPEN_AI)).toEqual({ error: "The answer has no list of models." });

    vi.mocked(Main.Util.fetch).mockRejectedValue(new TypeError("fetch failed"));
    expect(await discover(OPEN_AI)).toEqual({ error: "fetch failed." });
  });
});

describe("parseModelNames", () => {
  it("takes the models of Google that generate content, without their prefix", () => {
    expect(
      parseModelNames({
        models: [
          { name: "models/gemini-3.5-flash", supportedGenerationMethods: ["generateContent", "countTokens"] },
          { name: "models/some-vectors", supportedGenerationMethods: ["embedContent"] },
          { name: "models/gemini-3.5-flash-preview-tts", supportedGenerationMethods: ["generateContent"] },
        ],
      }),
    ).toEqual(["gemini-3.5-flash"]);
  });

  it("leaves out what is no chat model, and sorts the rest without duplicates", () => {
    const chat = ["gpt-5.4", "gpt-10", "olive-7b"];
    const other = [
      "gpt-image-2",
      "gemini-nano-banana-3",
      "text-embedding-3-large",
      "whisper-1",
      "gemini-3.5-live-preview",
      "deep-research-preview-04-2026",
    ];
    const data = [...other, ...chat.toReversed(), "gpt-5.4"].map((id) => ({ id }));

    expect(parseModelNames({ data: [...data, null, {}] })).toEqual(chat);
  });
});
