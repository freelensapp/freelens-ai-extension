// @vitest-environment jsdom

import { Renderer } from "@freelensapp/extensions";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BridgeRoute } from "../../../common/bridge/protocol";
import { encodeSseEvent } from "../../../common/bridge/sse";
import { ChatSessionStore, PreferencesStore } from "../../../common/store";
import { Message } from "../../components/message";
import { ApplicationContextProvider, useApplicationStatusStore } from "../../context/application-context";
import { BridgeIpc } from "../bridge/bridge-ipc";
import { getTextMessage } from "../objects/message-object-provider";
import useChatService, { STOPPED_NOTICE } from "./chat-service";
import { getChatSession } from "./chat-session";

import type { AgentRunEvent, AgentRunRequest, ApprovalRequest } from "../../../common/bridge/protocol";

const APPROVAL: ApprovalRequest = {
  approvalId: "approval-1",
  actionTitle: "USE MCP TOOL: kubectl_get",
  proposedYaml: "resourceType: pods",
  automaticModes: ["auto", "yolo"],
};

// The bridge in main, reduced to what the chat sends: every run request is
// recorded and answered with the next stream of `runs`.
let runs: AgentRunEvent[][];
let runRequests: AgentRunRequest[];
let clearRequests: number;
let compactRequests: unknown[];
// Set by a test whose compaction fails.
let compactError: string | undefined;

const answer = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const bridgeFetch = async (input: string | URL | Request, init?: RequestInit) => {
  const { pathname } = new URL(String(input));
  if (pathname === BridgeRoute.run) {
    runRequests.push(JSON.parse(String(init?.body)));
    // Main ends a stream with `done`, or with the `error` that ends it early.
    const events: { type: string }[] = runs.shift() ?? [];
    if (events.at(-1)?.type !== "error") {
      events.push({ type: "done" });
    }
    return new Response(events.map(encodeSseEvent).join(""), { headers: { "content-type": "text/event-stream" } });
  }
  if (pathname === BridgeRoute.compact) {
    compactRequests.push(JSON.parse(String(init?.body)));
    return compactError
      ? new Response(JSON.stringify({ error: compactError }), { status: 500 })
      : answer({ contextTokens: 12 });
  }
  if (pathname === BridgeRoute.clear) {
    clearRequests += 1;
    return answer({});
  }
  return answer({});
};

const Chat = () => {
  const { sendMessageToAgent, compact, stop } = useChatService();
  const { clearChat, chatMessages, isLoading, pendingApproval } = useApplicationStatusStore();
  return (
    <>
      <button type="button" onClick={() => sendMessageToAgent(getTextMessage("list the pods", true))}>
        Ask for a tool
      </button>
      <button type="button" onClick={() => sendMessageToAgent(getTextMessage("hello", true))}>
        Say hello
      </button>
      <button type="button" onClick={() => clearChat()}>
        Clear chat
      </button>
      <button type="button" onClick={stop}>
        Stop
      </button>
      <button type="button" onClick={compact}>
        Compact
      </button>
      <output>{isLoading ? "running" : pendingApproval ? "waiting" : "idle"}</output>
      <div>
        {chatMessages.map((message) => (
          <Message key={message.messageId} message={message} />
        ))}
      </div>
    </>
  );
};

const renderChat = (extension = {} as Renderer.LensExtension, tabId?: string) =>
  render(
    <ApplicationContextProvider extension={extension} tabId={tabId}>
      <Chat />
    </ApplicationContextProvider>,
  );

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const status = () => screen.getByRole("status").textContent;

beforeEach(() => {
  runs = [];
  runRequests = [];
  clearRequests = 0;
  compactRequests = [];
  compactError = undefined;
  vi.stubGlobal("fetch", vi.fn(bridgeFetch));
  const preferences = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  preferences.aiProxyPort = 4321;
  const ipc = BridgeIpc.createInstance({} as Renderer.LensExtension);
  vi.mocked(ipc.invoke).mockResolvedValue({ port: 4321, token: "token" });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  BridgeIpc.resetInstance();
  PreferencesStore.resetInstance();
  ChatSessionStore.resetInstance();
});

const CALL = { callId: "call-1", toolName: "kubectl_get", summary: "Pod", input: "resourceType: pods" };

// The accessible names of the marks at the end of the tool lines.
const callStates = () => screen.getAllByRole("img").map((mark) => mark.getAttribute("aria-label"));

describe("useChatService", () => {
  it("shows a call as a line that waits, and then its result, with the text around it", async () => {
    runs = [
      [
        { type: "text", text: "Let me look." },
        { type: "tool-call", call: CALL },
        { type: "text", text: "\n" },
        { type: "interrupt", value: APPROVAL },
      ],
      [
        { type: "tool-result", result: { callId: "call-1", outcome: "success", result: "web-1" } },
        { type: "text", text: "\n\n" },
        { type: "text", text: "One pod" },
        { type: "text", text: " runs." },
      ],
    ];
    renderChat();

    click("Ask for a tool");
    await waitFor(() => expect(status()).toBe("waiting"));
    expect(callStates()).toEqual(["Running"]);

    click("Approve");
    await screen.findByText("One pod runs.");
    expect(callStates()).toEqual(["Done"]);
    expect(getChatSession("default").messages.map(({ type, text }) => [type, text])).toEqual([
      ["message", "list the pods"],
      ["message", "Let me look."],
      ["tool", ""],
      ["interrupt", ""],
      ["message", "One pod runs."],
    ]);
  });

  it("shows a call as stopped when the run is stopped, fails, or a new prompt comes instead of an answer", async () => {
    const waiting: AgentRunEvent[] = [
      { type: "tool-call", call: CALL },
      { type: "interrupt", value: APPROVAL },
    ];
    runs = [
      waiting,
      waiting,
      [{ type: "text", text: "Hi there" }],
      [
        { type: "tool-call", call: CALL },
        { type: "error", error: { message: "The connection broke" } },
      ],
    ];
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderChat();

    click("Ask for a tool");
    await waitFor(() => expect(status()).toBe("waiting"));
    click("Stop");
    expect(callStates()).toEqual(["Stopped"]);

    click("Ask for a tool");
    await waitFor(() => expect(status()).toBe("waiting"));
    expect(callStates()).toEqual(["Stopped", "Running"]);
    click("Say hello");
    await screen.findByText(/Hi there/);
    expect(callStates()).toEqual(["Stopped", "Stopped"]);

    click("Ask for a tool");
    await screen.findByText(/The connection broke/);
    expect(callStates()).toEqual(["Stopped", "Stopped", "Stopped"]);
  });

  it("sends a message as a new prompt while an approval waits, and shows it as denied", async () => {
    runs = [[{ type: "interrupt", value: APPROVAL }], [{ type: "text", text: "Hi there" }]];
    renderChat();

    click("Ask for a tool");
    await waitFor(() => expect(status()).toBe("waiting"));
    click("Say hello");

    await screen.findByText(/Hi there/);
    expect(runRequests[1]?.input).toEqual({ kind: "message", text: "hello" });
    expect(screen.getByText("Denied")).toBeDefined();
    expect(status()).toBe("idle");
  });

  it("denies the approval that waits when it is stopped, without a run", async () => {
    runs = [[{ type: "interrupt", value: APPROVAL }]];
    renderChat();

    click("Ask for a tool");
    await waitFor(() => expect(status()).toBe("waiting"));
    click("Stop");

    expect(screen.getByText("Denied")).toBeDefined();
    expect(screen.getByText(STOPPED_NOTICE)).toBeDefined();
    expect(status()).toBe("idle");
    expect(runRequests).toHaveLength(1);
  });

  describe("with an answer in progress", () => {
    // An answer that goes on until its request is aborted.
    let send: (event: AgentRunEvent) => void;

    beforeEach(() => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string | URL, init?: RequestInit) => {
          if (new URL(String(input)).pathname !== BridgeRoute.run) return bridgeFetch(input, init);
          const body = new ReadableStream({
            start: (controller) => {
              send = (event) => controller.enqueue(new TextEncoder().encode(encodeSseEvent(event)));
              init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
              send({ type: "text", text: "It starts" });
            },
          });
          return new Response(body, { headers: { "content-type": "text/event-stream" } });
        }),
      );
    });

    it("ends it with a note when it is stopped", async () => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      renderChat();

      click("Say hello");
      await screen.findByText(/It starts/);
      click("Stop");

      expect(status()).toBe("idle");
      await waitFor(() => expect(screen.getByText(STOPPED_NOTICE)).toBeDefined());
      expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
      expect(consoleError).not.toHaveBeenCalled();
    });

    it("leaves nothing of it in a cleared chat", async () => {
      renderChat();

      click("Say hello");
      await screen.findByText(/It starts/);
      click("Clear chat");

      await waitFor(() => expect(status()).toBe("idle"));
      expect(clearRequests).toBe(1);
      expect(screen.queryByText(/It starts/)).toBeNull();
      expect(screen.queryByText(STOPPED_NOTICE)).toBeNull();
    });

    it("goes on while the chat page is closed, and is there when it opens again", async () => {
      const { unmount } = renderChat();
      click("Say hello");
      await screen.findByText(/It starts/);

      unmount();
      send({ type: "text", text: " and goes on" });
      await new Promise((resolve) => setTimeout(resolve));
      renderChat();

      expect(screen.getByText(/It starts and goes on/)).toBeDefined();
      expect(status()).toBe("running");
      click("Stop");
      expect(status()).toBe("idle");
    });

    it("keeps the text when the host sends an older state of the store back", async () => {
      renderChat();
      click("Say hello");
      await screen.findByText(/It starts/);
      const store = ChatSessionStore.getInstanceOrCreate<ChatSessionStore>();
      const older = store.toJSON();

      send({ type: "text", text: " and goes on" });
      await screen.findByText(/It starts and goes on/);
      store.fromStore(older);
      send({ type: "text", text: " to its end" });

      await screen.findByText(/It starts and goes on to its end/);
    });
  });

  it("marks the dock tab of the chat when a run ends, but for one that the user stopped", async () => {
    const notifyDockTab = vi.fn();
    const sendsHello = async () => {
      click("Say hello");
      await waitFor(() => expect(status()).not.toBe("running"));
      return notifyDockTab.mock.calls.splice(0);
    };
    const preferences = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
    renderChat({ notifyDockTab } as unknown as Renderer.LensExtension, "tab-1");

    runs = [[{ type: "text", text: "Hello" }]];
    expect(await sendsHello()).toEqual([["tab-1", { level: "info" }]]);

    runs = [[{ type: "interrupt", value: APPROVAL }]];
    expect(await sendsHello()).toEqual([["tab-1", { level: "error" }]]);

    runs = [[{ type: "error", error: { message: "The model is gone" } }]];
    expect(await sendsHello()).toEqual([["tab-1", { level: "error" }]]);

    // An approval that the mode answers does not wait for the user.
    preferences.temporaryMode = "auto";
    runs = [[{ type: "interrupt", value: APPROVAL }], [{ type: "text", text: "Done" }]];
    expect(await sendsHello()).toEqual([["tab-1", { level: "info" }]]);

    vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
    click("Say hello");
    click("Stop");
    await waitFor(() => expect(status()).toBe("idle"));
    expect(notifyDockTab).not.toHaveBeenCalled();
  });

  it("compacts the conversation and says so", async () => {
    renderChat();

    click("Compact");

    await screen.findByText("Conversation compacted manually");
    expect(compactRequests).toEqual([expect.objectContaining({ dropOnFailure: false })]);
  });

  it("shows why the conversation could not be compacted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    compactError = "The model does not answer.";
    renderChat();

    click("Compact");

    await screen.findByText(/Could not compact the conversation: The model does not answer/);
    expect(status()).toBe("idle");
  });

  it("sends the namespace filter of the cluster frame with a run", async () => {
    const { namespaceStore } = Renderer.K8sApi;
    renderChat();

    fireEvent.click(screen.getByRole("button", { name: "Say hello" }));
    await waitFor(() => expect(runRequests).toHaveLength(1));
    // With nothing selected the store gives every namespace as selected.
    expect(runRequests[0]?.namespaces).toEqual({ listed: ["default", "kube-system"], selected: [] });

    vi.spyOn(namespaceStore, "areAllSelectedImplicitly", "get").mockReturnValue(false);
    vi.spyOn(namespaceStore, "contextNamespaces", "get").mockReturnValue(["default"]);
    fireEvent.click(screen.getByRole("button", { name: "Say hello" }));
    await waitFor(() => expect(runRequests).toHaveLength(2));
    expect(runRequests[1]?.namespaces?.selected).toEqual(["default"]);
  });

  it("answers every approval by its own id in a mode that approves it", async () => {
    PreferencesStore.getInstanceOrCreate<PreferencesStore>().temporaryMode = "auto";
    runs = [
      [{ type: "interrupt", value: APPROVAL }],
      [{ type: "interrupt", value: { ...APPROVAL, approvalId: "approval-2" } }],
      [{ type: "text", text: "Both done" }],
    ];
    renderChat();

    fireEvent.click(screen.getByRole("button", { name: "Ask for a tool" }));

    await screen.findByText(/Both done/);
    expect(runRequests.slice(1).map(({ input }) => input)).toEqual([
      { kind: "resume", answer: "yes", approvalId: "approval-1" },
      { kind: "resume", answer: "yes", approvalId: "approval-2" },
    ]);
  });

  it("asks again once the mode is changed during a run", async () => {
    const preferences = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
    preferences.temporaryMode = "auto";
    runs = [
      [{ type: "interrupt", value: APPROVAL }],
      [{ type: "interrupt", value: { ...APPROVAL, approvalId: "approval-2" } }],
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string, init?: RequestInit) => {
        if (runRequests.length === 1) {
          preferences.temporaryMode = null;
        }
        return bridgeFetch(input, init);
      }),
    );
    renderChat();

    fireEvent.click(screen.getByRole("button", { name: "Ask for a tool" }));

    await screen.findByRole("button", { name: "Approve" });
    expect(screen.getByText("Auto-approved")).toBeDefined();
    expect(runRequests).toHaveLength(2);
  });

  it("asks in a mode that does not approve the action", async () => {
    vi.mocked(Renderer.Catalog.getActiveCluster).mockReturnValue({ id: "cluster-a" } as never);
    getChatSession("cluster-a").update({ permissionMode: "acceptEdits" });
    runs = [[{ type: "interrupt", value: APPROVAL }]];
    renderChat();

    fireEvent.click(screen.getByRole("button", { name: "Ask for a tool" }));

    fireEvent.click(await screen.findByRole("button", { name: "Deny" }));
    await waitFor(() => expect(runRequests).toHaveLength(2));
    expect(runRequests[1]?.input).toEqual({ kind: "resume", answer: "no", approvalId: "approval-1" });
    expect(screen.getByText("Denied")).toBeDefined();
  });

  it("sends the next message as a new prompt once the chat with a pending approval is cleared", async () => {
    runs = [[{ type: "interrupt", value: APPROVAL }], [{ type: "text", text: "Hi there" }]];
    renderChat();

    fireEvent.click(screen.getByRole("button", { name: "Ask for a tool" }));
    await waitFor(() => expect(status()).toBe("waiting"));
    fireEvent.click(screen.getByRole("button", { name: "Clear chat" }));
    await waitFor(() => expect(clearRequests).toBe(1));

    await waitFor(() => expect(status()).toBe("idle"));

    fireEvent.click(screen.getByRole("button", { name: "Say hello" }));

    await screen.findByText(/Hi there/);
    expect(runRequests[1]?.input).toEqual({ kind: "message", text: "hello" });
  });

  it("offers no retry when main has no approval to answer", async () => {
    runs = [
      [{ type: "interrupt", value: APPROVAL }],
      [{ type: "error", error: { message: "There is no pending approval to answer.", code: "no-pending-approval" } }],
    ];
    renderChat();

    click("Ask for a tool");
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));

    await screen.findByText(/There is no pending approval to answer/);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    await waitFor(() => expect(status()).toBe("idle"));
  });

  it("offers a retry of a run that failed", async () => {
    runs = [[{ type: "error", error: { message: "The AI endpoint answered with a server error." } }]];
    renderChat();

    fireEvent.click(screen.getByRole("button", { name: "Say hello" }));

    await screen.findByText(/answered with a server error/);
    expect(screen.getByRole("button", { name: "Retry" })).toBeDefined();
  });

  it("resets the approval state even when main cannot clear the conversation", async () => {
    runs = [[{ type: "interrupt", value: APPROVAL }]];
    renderChat();

    fireEvent.click(screen.getByRole("button", { name: "Ask for a tool" }));
    await waitFor(() => expect(status()).toBe("waiting"));
    PreferencesStore.getInstanceOrCreate<PreferencesStore>().aiProxyPort = null;
    fireEvent.click(screen.getByRole("button", { name: "Clear chat" }));

    await waitFor(() => expect(screen.queryByText(/kubectl_get/)).toBeNull());
    await waitFor(() => expect(status()).toBe("idle"));
    expect(clearRequests).toBe(0);
  });
});
