// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AIProviders } from "../../../common/provider/ai-models";
import { DISCOVER_MODELS_CHANNEL } from "../../../common/provider/model-discovery";
import { PreferencesStore } from "../../../common/store";
import { ModelDiscoveryIpc } from "../../business/provider/model-discovery-ipc";
import { ModelPicker } from "./model-picker";

import type { Renderer } from "@freelensapp/extensions";

const { ANTHROPIC } = AIProviders;

let invoke: ReturnType<typeof vi.mocked<ModelDiscoveryIpc["invoke"]>>;
const onPick = vi.fn();

const field = () => screen.getByRole("combobox", { name: "Model to add" });
const open = () => act(async () => fireEvent.focus(field()));
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const offered = () =>
  screen
    .getAllByRole("button")
    .map((button) => button.textContent)
    .filter((text) => text !== "Clear");

beforeEach(() => {
  PreferencesStore.resetInstance();
  PreferencesStore.getInstanceOrCreate<PreferencesStore>().models = [{ provider: ANTHROPIC, name: "claude-opus-5-6" }];
  invoke = vi.mocked(ModelDiscoveryIpc.createInstance({} as Renderer.LensExtension).invoke);
  onPick.mockReset();
  render(<ModelPicker provider={ANTHROPIC} onPick={onPick} />);
});

afterEach(() => {
  cleanup();
  ModelDiscoveryIpc.resetInstance();
});

describe("ModelPicker", () => {
  it("offers the models of the provider that are not in the list yet, once it is opened", async () => {
    invoke.mockResolvedValue({ models: ["claude-haiku-5-5", "claude-opus-5-6"] });
    expect(invoke).not.toHaveBeenCalled();

    await open();

    expect(invoke).toHaveBeenCalledWith(DISCOVER_MODELS_CHANNEL, { provider: ANTHROPIC });
    expect(offered()).toEqual(["claude-haiku-5-5"]);
    fireEvent.click(screen.getByRole("button", { name: "claude-haiku-5-5" }));
    expect(onPick).toHaveBeenCalledWith("claude-haiku-5-5");
  });

  it("offers a typed name that the provider does not list", async () => {
    invoke.mockResolvedValue({ models: ["claude-haiku-5-5"] });
    await open();

    type(" my-alias ");
    fireEvent.click(screen.getByRole("button", { name: 'Add "my-alias"' }));
    expect(onPick).toHaveBeenCalledWith("my-alias");

    type("claude-haiku-5-5");
    expect(offered()).toEqual(["claude-haiku-5-5"]);
    type("claude-opus-5-6");
    expect(offered()).toEqual(["claude-haiku-5-5"]);
  });

  it("tells why there is no list, and still takes a typed name", async () => {
    invoke.mockResolvedValue({ error: "invalid x-api-key." });
    await open();

    expect(
      screen.getByText("Could not list the models of Anthropic: invalid x-api-key. Type a name to add it."),
    ).toBeDefined();
    type("claude-haiku-5-5");
    expect(offered()).toEqual(['Add "claude-haiku-5-5"']);

    invoke.mockResolvedValue({ models: ["claude-haiku-5-5"] });
    await open();
    expect(screen.queryByText(/Could not list/)).toBeNull();
  });

  it("keeps the answer to the last request", async () => {
    let answerFirst: (value: unknown) => void = () => {};
    invoke.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
    invoke.mockResolvedValueOnce({ models: ["second"] });

    await open();
    await open();
    await act(async () => answerFirst({ models: ["first"] }));

    expect(offered()).toEqual(["second"]);
  });
});
