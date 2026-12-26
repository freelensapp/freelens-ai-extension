// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BridgeRoute } from "../../common/bridge/protocol";
import { AIProviders } from "../../common/provider/ai-models";
import { modelKey } from "../../common/provider/model-list";
import { ChatSessionStore, PreferencesStore } from "../../common/store";
import { getFromBridge } from "../business/bridge/bridge-client";
import { getTextMessage } from "../business/objects/message-object-provider";
import { ApplicationContextProvider, useApplicationStatusStore } from "./application-context";

import type { Renderer } from "@freelensapp/extensions";

vi.mock("../business/bridge/bridge-client", () => ({
  streamFromBridge: vi.fn(),
  getFromBridge: vi.fn(async () => ({})),
  postToBridge: vi.fn(),
}));

let context: ReturnType<typeof useApplicationStatusStore>;

const Probe = () => {
  context = useApplicationStatusStore();
  return <span data-testid="mode">{context.permissionMode}</span>;
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  PreferencesStore.resetInstance();
  ChatSessionStore.resetInstance();
});

const ConfigureAgent = () => {
  const { navigateToPreferences } = useApplicationStatusStore();
  return (
    <button type="button" onClick={navigateToPreferences}>
      Configure agent
    </button>
  );
};

const renderProvider = async () => {
  render(
    <StrictMode>
      <ApplicationContextProvider extension={{} as Renderer.LensExtension}>
        <Probe />
      </ApplicationContextProvider>
    </StrictMode>,
  );
  await act(async () => {});
};

describe("ApplicationContextProvider", () => {
  it("opens the preferences of the extension it is given", () => {
    const navigateToPreferences = vi.fn();
    const extension = { navigateToPreferences } as unknown as Renderer.LensExtension;

    render(
      <ApplicationContextProvider extension={extension}>
        <ConfigureAgent />
      </ApplicationContextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Configure agent" }));

    expect(navigateToPreferences).toHaveBeenCalledTimes(1);
  });

  it("saves the messages without an update of a component that renders", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await renderProvider();

    await act(async () => {
      context.addMessage(getTextMessage("Hello", true));
      context.updateLastMessage("Hi");
      context.updateLastMessage(" there");
    });

    expect(context.chatMessages?.map(({ text }) => text)).toEqual(["Hello", "Hi there"]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("shows a mode as soon as it is picked, and gives it to a run at once", async () => {
    await renderProvider();
    const { getPermissionMode, setPermissionMode } = context;

    act(() => {
      setPermissionMode("acceptEdits");
      expect(getPermissionMode()).toBe("acceptEdits");
    });

    expect(screen.getByTestId("mode").textContent).toBe("acceptEdits");
  });

  it("tells once that the chat has reached its cost limit, and again after a higher one", async () => {
    const model = { provider: AIProviders.OPEN_AI, name: "gpt-5.5" };
    const preferences = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
    preferences.models = [model];
    preferences.aiProxyPort = 4321;
    preferences.sessionCostLimit = 5;
    vi.mocked(getFromBridge).mockResolvedValue({ [modelKey(model)]: { inputCostPerToken: 1, outputCostPerToken: 1 } });
    await renderProvider();
    const use = (output: number) => act(async () => context.addTokenUsage({ input: 0, cached: 0, output }));
    const notices = () => context.chatMessages.map(({ text }) => text);

    await use(4);
    expect(notices()).toEqual([]);
    await use(2);
    await use(1);
    expect(notices()).toEqual(["This chat has cost about $6.00 and reached its limit of $5.00. The agent goes on."]);
    expect(context.tokenUsage.output).toBe(7);

    preferences.sessionCostLimit = 8;
    await use(1);
    expect(notices()).toHaveLength(2);
    preferences.sessionCostLimit = 0;
    await use(100);
    expect(notices()).toHaveLength(2);
  });

  it("takes the context that the model was loaded with before the limit of the price list", async () => {
    const model = { provider: AIProviders.OPEN_AI, name: "qwen" };
    const preferences = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
    preferences.models = [model];
    preferences.aiProxyPort = 4321;
    let contextSize: number | undefined;
    const pricing = { inputCostPerToken: 1, outputCostPerToken: 1, maxInputTokens: 262_144 };
    vi.mocked(getFromBridge).mockImplementation(async (route) =>
      route === BridgeRoute.contextSize ? { contextSize } : { [modelKey(model)]: pricing },
    );
    await renderProvider();
    expect(context.getMaxInputTokens()).toBe(262_144);

    // The first run loads the model.
    contextSize = 16_384;
    await act(() => context.performRun(async () => {}));
    expect(context.getMaxInputTokens()).toBe(16_384);
    expect(context.isMaxInputTokensKnown).toBe(true);
  });
});
