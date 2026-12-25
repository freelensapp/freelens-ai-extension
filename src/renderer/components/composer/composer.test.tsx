// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_PROMPT_SHORTCUTS } from "../../../common/chat/prompt-shortcuts";
import { MessageType } from "../../../common/objects/message-type";
import { AIProviders } from "../../../common/provider/ai-models";
import { modelKey } from "../../../common/provider/model-list";
import { ChatSessionStore, PreferencesStore } from "../../../common/store";
import { getFromBridge, postToBridge, streamFromBridge } from "../../business/bridge/bridge-client";
import { ApplicationContextProvider } from "../../context/application-context";
import { Composer } from "./composer";

import type { Renderer } from "@freelensapp/extensions";

import type { MessageObject } from "../../../common/objects/message-object";

vi.mock("../../business/bridge/bridge-client", () => ({
  streamFromBridge: vi.fn(),
  getFromBridge: vi.fn(),
  postToBridge: vi.fn(),
}));

const preferences = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();
const extension = { navigateToPreferences: vi.fn() };
const gpt = { provider: AIProviders.OPEN_AI, name: "gpt-5.5" };

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  preferences().models = [gpt, { ...gpt, name: "gpt-5.4" }];
  preferences().selectModel(gpt);
  preferences().savedKeys = [AIProviders.OPEN_AI];
  preferences().aiProxyPort = 4321;
  vi.mocked(getFromBridge).mockImplementation(async (path) =>
    path === "/agent/tools"
      ? { tools: [{ name: "freelens_resources", description: "Lists resources" }] }
      : {
          [modelKey(gpt)]: { inputCostPerToken: 1, outputCostPerToken: 1, maxInputTokens: 1000 },
        },
  );
  vi.mocked(postToBridge).mockResolvedValue({});
  vi.mocked(streamFromBridge).mockImplementation(async function* () {});
});

afterEach(() => {
  cleanup();
  // React reports a list child without a key, and an attribute the DOM does not take.
  const reported = [...consoleError.mock.calls];
  vi.restoreAllMocks();
  vi.clearAllMocks();
  window.sessionStorage.clear();
  PreferencesStore.resetInstance();
  ChatSessionStore.resetInstance();
  expect(reported).toEqual([]);
});

const saveChat = (chat: { messages?: MessageObject[]; lastInputTokens?: number; output?: number }) =>
  ChatSessionStore.getInstanceOrCreate<ChatSessionStore>().save("default", {
    conversationId: "t1",
    messages: chat.messages ?? [],
    tokenUsage: { input: 0, cached: 0, output: chat.output ?? 0 },
    lastInputTokens: chat.lastInputTokens ?? 0,
  });

const renderComposer = async () => {
  render(
    <ApplicationContextProvider extension={extension as unknown as Renderer.LensExtension}>
      <Composer />
    </ApplicationContextProvider>,
  );
  // The prices of the models.
  await act(async () => {});
};

const field = () => screen.getByPlaceholderText("Write a message about this cluster...") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(field(), { target: { value } });
// With the end of the run that Enter may start.
const press = (key: string) =>
  act(async () => {
    fireEvent.keyDown(field(), { key });
  });
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const sentPrompts = () =>
  vi.mocked(streamFromBridge).mock.calls.map(([, body]) => (body as { input: { text: string } }).input.text);

describe("Composer", () => {
  it("sends the text with Enter, and starts a new line with Shift+Enter", async () => {
    await renderComposer();

    type("list the pods");
    fireEvent.keyDown(field(), { key: "Enter", shiftKey: true });
    expect(sentPrompts()).toEqual([]);
    await press("Enter");

    expect(sentPrompts()).toEqual(["list the pods"]);
    expect(field().value).toBe("");
  });

  it("offers Stop while an approval waits, and keeps the text typed meanwhile", async () => {
    saveChat({ messages: [{ messageId: "1", type: MessageType.INTERRUPT, text: "", approved: null, sent: false }] });
    await renderComposer();

    type("and then?");
    await press("Enter");

    expect(field().value).toBe("and then?");
    expect(sentPrompts()).toEqual([]);
    fireEvent.click(button("Stop"));
    expect(button("Send").disabled).toBe(false);
  });

  it("completes a slash command with the keys, and runs it with the next Enter", async () => {
    await renderComposer();

    type("/");
    expect(within(screen.getByRole("listbox")).getAllByRole("option")).toHaveLength(6);
    await press("ArrowDown");
    await press("Enter");
    expect(field().value).toBe("/tools");
    expect(screen.queryByRole("listbox")).toBeNull();
    await press("Enter");

    await within(screen.getByRole("dialog", { name: "Tools" })).findByText("freelens_resources");
    expect(field().value).toBe("");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sentPrompts()).toEqual([]);
  });

  it("sends a text that only looks like a command", async () => {
    await renderComposer();

    type("/etc/hosts is wrong in my pods");
    await press("Enter");

    expect(sentPrompts()).toEqual(["/etc/hosts is wrong in my pods"]);
  });

  it("clears the chat from the menu", async () => {
    saveChat({
      messages: [{ messageId: "1", type: MessageType.MESSAGE, text: "hi", sent: true }],
      lastInputTokens: 500,
    });
    await renderComposer();
    expect(button(/^Context 50% used/)).toBeDefined();

    fireEvent.click(button("Commands"));
    fireEvent.click(screen.getByRole("menuitem", { name: /Clear conversation/ }));

    await waitFor(() => expect(button(/^Context 0% used/)).toBeDefined());
    expect(postToBridge).toHaveBeenCalledWith("/agent/clear", expect.objectContaining({ clusterId: "default" }));
  });

  it("has nothing to compact in an empty chat", async () => {
    await renderComposer();

    fireEvent.click(button("Commands"));

    expect((screen.getByRole("menuitem", { name: /Compact/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the cost against the limit of the preferences", async () => {
    preferences().sessionCostLimit = 4;
    saveChat({ output: 3 });
    await renderComposer();

    fireEvent.click(button("Cost of this chat: $3.00 of the limit of $4.00. Open usage."));
    expect(screen.getByText("$3.00 / $4.00 (75%)")).toBeDefined();

    act(() => {
      preferences().sessionCostLimit = 0;
    });
    expect(button("Cost of this chat: $3.00. Open usage.")).toBeDefined();
  });

  it("shows no cost of a model without a known price", async () => {
    vi.mocked(getFromBridge).mockResolvedValue({});
    await renderComposer();

    expect(screen.queryByRole("button", { name: /^Cost/ })).toBeNull();
    expect(button(/^Context/)).toBeDefined();
  });

  it("switches the model", async () => {
    const [, second] = preferences().models;
    await renderComposer();

    fireEvent.click(button(/^Model: /));
    fireEvent.click(screen.getByRole("option", { name: new RegExp(second.name) }));

    expect(preferences().selectedModel).toBe(second.name);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button(`Model: ${second.name}`)).toBeDefined();
  });

  it("offers another model whose provider has a key while the selected one has none", async () => {
    const claude = { provider: AIProviders.ANTHROPIC, name: preferences().selectedModel };
    preferences().models = [...preferences().models, claude];
    preferences().savedKeys = [AIProviders.ANTHROPIC];
    preferences().setProviderEnabled(AIProviders.ANTHROPIC, true);
    await renderComposer();

    expect(button("Configure agent")).toBeDefined();
    fireEvent.click(button(/^Model: /));
    const models = within(screen.getByRole("dialog"));
    expect(models.getAllByRole("option", { selected: true })).toHaveLength(1);
    fireEvent.click(models.getByRole("option", { name: /Anthropic/ }));

    expect(preferences().selection).toEqual(claude);
    expect(screen.queryByRole("button", { name: "Configure agent" })).toBeNull();
  });

  it("does not offer the models of a provider that is turned off", async () => {
    preferences().models = [...preferences().models, { provider: AIProviders.ANTHROPIC, name: "claude-opus-5-6" }];
    preferences().savedKeys = [AIProviders.OPEN_AI, AIProviders.ANTHROPIC];
    await renderComposer();

    fireEvent.click(button(/^Model: /));

    expect(within(screen.getByRole("dialog")).queryByRole("option", { name: /Anthropic/ })).toBeNull();
  });

  it("offers no model until one is added", async () => {
    preferences().models = [];
    preferences().selectModel(undefined);
    await renderComposer();

    expect(button("Configure agent")).toBeDefined();
    expect(screen.queryByRole("button", { name: /^Model/ })).toBeNull();
  });

  it("leads to the preferences while no agent is configured", async () => {
    preferences().savedKeys = [];
    await renderComposer();

    fireEvent.click(button("Configure agent"));

    expect(extension.navigateToPreferences).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /^Model/ })).toBeNull();
  });

  it("puts a ready question into the field, where another one can take its place", async () => {
    const [first, second] = BUILTIN_PROMPT_SHORTCUTS;
    preferences().promptShortcuts = '[{ "title": "Own", "prompt": "My question" }]';
    await renderComposer();

    fireEvent.click(button(first.title));
    expect(field().value).toBe(first.prompt);
    fireEvent.click(button(second.title));
    expect(field().value).toBe(second.prompt);
    fireEvent.click(button("Own"));
    expect(field().value).toBe("My question");
    type("My question, changed");

    expect(screen.queryByRole("button", { name: "Own" })).toBeNull();
    expect(sentPrompts()).toEqual([]);
  });

  it("keeps the built-in questions during a chat only when the preferences say so", async () => {
    saveChat({ messages: [{ messageId: "1", type: MessageType.MESSAGE, text: "hi", sent: true }] });
    preferences().promptShortcuts = '[{ "title": "Own", "prompt": "My question" }]';
    await renderComposer();
    expect(button(BUILTIN_PROMPT_SHORTCUTS[0].title)).toBeDefined();

    act(() => {
      preferences().keepBuiltinShortcuts = false;
    });

    expect(screen.queryByRole("button", { name: BUILTIN_PROMPT_SHORTCUTS[0].title })).toBeNull();
    expect(button("Own")).toBeDefined();
  });
});
