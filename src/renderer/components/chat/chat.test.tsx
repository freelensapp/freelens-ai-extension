// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatSessionStore, PreferencesStore } from "../../../common/store";
import { getFromBridge, streamFromBridge } from "../../business/bridge/bridge-client";
import { getExplainMessage, getInterruptMessage, getTextMessage } from "../../business/objects/message-object-provider";
import { getChatSession } from "../../business/service/chat-session";
import { ApplicationContextProvider } from "../../context/application-context";
import { Chat } from "./chat";

import type { Renderer } from "@freelensapp/extensions";

import type { ApprovalRequest } from "../../../common/bridge/protocol";
import type { MessageObject } from "../../../common/objects/message-object";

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

  it("goes to the end of the transcript when a prompt is sent", async () => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(5000);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(500);
    PreferencesStore.getInstanceOrCreate<PreferencesStore>().explainEvent = {} as MessageObject;
    const session = getChatSession("default");
    session.update({ messages: [getTextMessage("Hello", true), getTextMessage("Hi", false)] });
    await renderChat();
    const transcript = document.querySelector<HTMLElement>('[class*="_transcript_"]')!;
    transcript.scrollTop = 100;
    fireEvent.scroll(transcript);
    expect(screen.getByText("Jump to latest")).toBeDefined();

    // An answer leaves the user where they read.
    await act(async () => session.update({ messages: [...session.messages, getTextMessage("More", false)] }));
    expect(transcript.scrollTop).toBe(100);

    await act(async () => session.update({ messages: [...session.messages, getTextMessage("Fix it", true)] }));
    expect(transcript.scrollTop).toBe(5000);
    expect(screen.queryByText("Jump to latest")).toBeNull();
  });
});
