import { afterEach, describe, expect, it, vi } from "vitest";
import { AIProviders, DEFAULT_OPENAI_BASE_URL } from "../../common/provider/ai-models";
import { PreferencesStore } from "../../common/store";
import { parseLoadedContext, resolveContextSize } from "./context-size";

import type { Main } from "@freelensapp/extensions";

type HostFetch = typeof Main.Util.fetch;

const loaded = (id: string, context_length: number) => ({ id, config: { context_length, parallel: 4 } });

const LM_STUDIO = {
  models: [
    { key: "qwen3.5-4b-mlx", max_context_length: 262144, loaded_instances: [loaded("qwen3.5-4b-mlx", 16384)] },
    { key: "gemma-4", max_context_length: 131072, loaded_instances: [loaded("small", 4096), loaded("large", 32768)] },
    { key: "not-loaded", max_context_length: 32768, loaded_instances: [] },
  ],
};

describe("parseLoadedContext", () => {
  it.each([
    ["qwen3.5-4b-mlx", 16384],
    ["large", 32768],
    ["gemma-4", 4096],
    ["not-loaded", undefined],
    ["other", undefined],
  ])("reads the context that %s was loaded with", (model, size) => {
    expect(parseLoadedContext(LM_STUDIO, model)).toBe(size);
  });

  it.each([null, {}, { models: "none" }, { data: [{ id: "a" }] }, { models: [null, { key: "a" }] }])(
    "tells nothing for the answer %j of another server",
    (json) => {
      expect(parseLoadedContext(json, "a")).toBeUndefined();
    },
  );
});

describe("resolveContextSize", () => {
  afterEach(() => PreferencesStore.resetInstance());

  const resolve = (changes: Partial<PreferencesStore>, answer: () => unknown = () => LM_STUDIO) => {
    const preferences = Object.assign(PreferencesStore.getInstanceOrCreate<PreferencesStore>(), {
      openAIBaseUrl: "http://localhost:1234/v1/",
      models: [{ provider: AIProviders.OPEN_AI, name: "qwen3.5-4b-mlx" }],
      ...changes,
    });
    const fetch = vi.fn<HostFetch>(async () => new Response(JSON.stringify(answer())) as never);
    return { fetch, size: resolveContextSize({ preferences, getApiKey: async () => "secret", fetch }) };
  };

  it("asks LM Studio, with the key", async () => {
    const { fetch, size } = resolve({});

    expect(await size).toBe(16384);
    expect(String(fetch.mock.calls[0][0])).toBe("http://localhost:1234/api/v1/models");
    expect(fetch.mock.calls[0][1]?.headers).toEqual({ authorization: "Bearer secret" });
  });

  it("takes the size of the user before it", async () => {
    const { fetch, size } = resolve({ openAIContextSize: 8192 });

    expect(await size).toBe(8192);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("knows none for the API of a provider, whatever the user set for their own server", async () => {
    const ofOpenAI = resolve({ openAIBaseUrl: DEFAULT_OPENAI_BASE_URL, openAIContextSize: 8192 });
    expect(await ofOpenAI.size).toBeUndefined();
    expect(ofOpenAI.fetch).not.toHaveBeenCalled();

    const ofAnthropic = resolve({
      activeProvider: AIProviders.ANTHROPIC,
      models: [{ provider: AIProviders.ANTHROPIC, name: "claude" }],
      openAIContextSize: 8192,
    });
    expect(await ofAnthropic.size).toBeUndefined();
  });

  it("knows none when the server does not answer", async () => {
    const { size } = resolve({}, () => {
      throw new Error("refused");
    });

    expect(await size).toBeUndefined();
  });
});
