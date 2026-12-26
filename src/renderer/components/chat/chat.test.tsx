// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatSessionStore, PreferencesStore } from "../../../common/store";
import { getFromBridge, streamFromBridge } from "../../business/bridge/bridge-client";
import { getExplainMessage, getInterruptMessage } from "../../business/objects/message-object-provider";
import { getChatSession } from "../../business/service/chat-session";
import { ApplicationContextProvider } from "../../context/application-context";
import { Chat } from "./chat";

import type { Renderer } from "@freelensapp/extensions";

import type { ApprovalRequest } from "../../../common/bridge/protocol";

vi.mock("../../business/bridge/bridge-client", () => ({
  streamFromBridge: vi.fn(),
  getFromBridge: vi.fn(),
  postToBridge: vi.fn(),
}));

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.mocked(getFromBridge).mockResolvedValue({});
  vi.mocked(streamFromBridge).mockImplementation(async function* () {
    yield { type: "text", text: "The image is missing." } as never;
  });
  PreferencesStore.getInstanceOrCreate<PreferencesStore>().explainEvent = getExplainMessage("BackOff");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  PreferencesStore.resetInstance();
  ChatSessionStore.resetInstance();
});

// As Freelens dev renders it: every effect runs twice.
const renderChat = async () => {
  render(
    <StrictMode>
      <ApplicationContextProvider extension={{} as Renderer.LensExtension}>
        <Chat />
      </ApplicationContextProvider>
    </StrictMode>,
  );
  await act(async () => {});
};

describe("Chat", () => {
  it("explains the event picked on another page once", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await renderChat();

    expect(streamFromBridge).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("BackOff")).toHaveLength(1);
    expect(screen.getByText("The image is missing.")).toBeDefined();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("explains an event picked during a run once the run ends", async () => {
    let end = () => {};
    void getChatSession("default").perform(
      () =>
        new Promise((resolve) => {
          end = resolve;
        }),
    );
    await renderChat();
    expect(screen.getByRole("status", { name: "Thinking" })).toBeDefined();
    expect(streamFromBridge).not.toHaveBeenCalled();

    await act(async () => end());

    expect(streamFromBridge).toHaveBeenCalledTimes(1);
    expect(screen.getByText("BackOff")).toBeDefined();
  });

  it("explains an event picked while an approval waits once it is answered", async () => {
    const session = getChatSession("default");
    const approval = getInterruptMessage({ actionTitle: "DELETE POD", approvalId: "a1" } as ApprovalRequest);
    session.update({ messages: [approval] });
    await renderChat();
    expect(streamFromBridge).not.toHaveBeenCalled();

    await act(async () => session.update({ messages: [{ ...approval, approved: false }] }));

    expect(streamFromBridge).toHaveBeenCalledTimes(1);
  });

  it("counts the tokens and the context of an explanation", async () => {
    vi.mocked(streamFromBridge).mockImplementation(async function* () {
      yield { type: "text", text: "The image is missing." } as never;
      yield { type: "usage", tokenUsage: { input: 300, cached: 0, output: 20 } } as never;
      yield { type: "context", addedTokens: 8 } as never;
    });
    const session = getChatSession("default");
    session.update({ lastInputTokens: 5000 });
    await renderChat();

    expect(session.tokenUsage).toEqual({ input: 300, cached: 0, output: 20 });
    expect(session.lastInputTokens).toBe(5008);
  });
});
