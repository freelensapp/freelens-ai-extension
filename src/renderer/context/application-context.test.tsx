// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatSessionStore, PreferencesStore } from "../../common/store";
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
});
