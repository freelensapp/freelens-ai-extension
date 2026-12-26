// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AIProviders } from "../../../common/provider/ai-models";
import { ChatSessionStore, PreferencesStore } from "../../../common/store";
import { getFromBridge, streamFromBridge } from "../../business/bridge/bridge-client";
import { getInterruptMessage, getTextMessage } from "../../business/objects/message-object-provider";
import { getChatSession } from "../../business/service/chat-session";
import { ApplicationContextProvider } from "../../context/application-context";
import { pendingPrompt } from "../ask-dialog/ask-state";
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
  const preferences = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  preferences.models = [{ provider: AIProviders.OPEN_AI, name: "gpt-5.5" }];
  preferences.savedKeys = [AIProviders.OPEN_AI];
});

afterEach(() => {
  cleanup();
  pendingPrompt.take();
  window.sessionStorage.clear();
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
  const field = () => screen.getByPlaceholderText<HTMLTextAreaElement>("Write a message about this cluster...");

  it("sends the prompt of the dialog once, on the page it opens and on an open one", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    pendingPrompt.set("Why is it crashing?");
    await renderChat();

    expect(streamFromBridge).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("Why is it crashing?")).toHaveLength(1);
    expect(screen.getByText("The image is missing.")).toBeDefined();

    await act(async () => pendingPrompt.set("Is it fine now?"));

    expect(streamFromBridge).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText("Is it fine now?")).toHaveLength(1);
    expect(field().value).toBe("");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("leaves the prompt of the dialog in the field during a run, after what is there", async () => {
    void getChatSession("default").perform(() => new Promise(() => {}));
    await renderChat();
    fireEvent.change(field(), { target: { value: "My draft" } });

    await act(async () => pendingPrompt.set("Why is it crashing?"));

    expect(field().value).toBe("My draft\n\nWhy is it crashing?");
    expect(streamFromBridge).not.toHaveBeenCalled();
  });

  it("does not deny a waiting approval with the prompt of the dialog", async () => {
    const approval = getInterruptMessage({ actionTitle: "DELETE POD", approvalId: "a1" } as ApprovalRequest);
    getChatSession("default").update({ messages: [approval] });
    pendingPrompt.set("Why is it crashing?");
    await renderChat();

    expect(field().value).toBe("Why is it crashing?");
    expect(getChatSession("default").messages[0].approved).toBeNull();
  });

  it("keeps the prompt of the dialog in the field until the agent is configured", async () => {
    PreferencesStore.getInstanceOrCreate<PreferencesStore>().savedKeys = [];
    pendingPrompt.set("Why is it crashing?");
    await renderChat();

    expect(field().value).toBe("Why is it crashing?");
    expect(streamFromBridge).not.toHaveBeenCalled();
  });

  it("goes to the end of the transcript when a prompt is sent", async () => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(5000);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(500);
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
