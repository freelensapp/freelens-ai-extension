import { afterEach, describe, expect, it } from "vitest";
import { AIProviders } from "../provider/ai-models";
import { type PreferencesModel, PreferencesStore } from "./preferences-store";

const { OPEN_AI, ANTHROPIC, GOOGLE } = AIProviders;

const gpt = { provider: OPEN_AI, name: "gpt-5.5" };
const otherGpt = { provider: OPEN_AI, name: "gpt-5.4" };
const claude = { provider: ANTHROPIC, name: "claude-opus-5-6" };

const store = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

afterEach(() => PreferencesStore.resetInstance());

describe("the active provider", () => {
  it("offers its own models only, and keeps the one selected of each provider", () => {
    store().models = [gpt, otherGpt, claude];
    store().selectModel(otherGpt);
    expect(store().offeredModels).toEqual([gpt, otherGpt]);

    store().activeProvider = ANTHROPIC;
    expect(store().offeredModels).toEqual([claude]);
    expect(store().selection).toEqual(claude);

    store().activeProvider = OPEN_AI;
    expect(store().selection).toEqual(otherGpt);
  });

  it("has no selection without a model, or when no provider is turned on", () => {
    store().models = [gpt];
    store().activeProvider = GOOGLE;
    expect(store().selection).toBeUndefined();

    store().activeProvider = null;
    expect(store().selection).toBeUndefined();
    store().fromStore(store().toJSON());
    expect(store().activeProvider).toBeNull();
  });

  it("falls back to the first model when the selected one is gone", () => {
    store().models = [gpt, otherGpt];
    store().selectModel(otherGpt);
    store().models = [gpt];

    expect(store().selection).toEqual(gpt);
  });
});

describe("fromStore", () => {
  it("takes the selected model of an earlier version, which had OpenAI only", () => {
    const { activeProvider: _provider, selectedModels: _models, ...earlier } = store().toJSON();

    store().fromStore({ ...earlier, models: [gpt, otherGpt], selectedModel: "gpt-5.4" } as PreferencesModel);

    expect(store().selection).toEqual(otherGpt);
  });

  it("turns off a provider that it does not know", () => {
    store().fromStore({ ...store().toJSON(), activeProvider: "of-a-later-version" as AIProviders });

    expect(store().activeProvider).toBeNull();
  });
});
