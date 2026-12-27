import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MessageType } from "../objects/message-type";
import { emptyTokenUsage } from "../service/token-usage";
import { type ChatSession, ChatSessionStore } from "./chat-session-store";

const chat = (...texts: string[]): ChatSession => ({
  conversationId: "conversation",
  messages: texts.map((text) => ({ messageId: text, type: MessageType.MESSAGE, text, sent: true })),
  tokenUsage: emptyTokenUsage(),
  lastInputTokens: 0,
});

// Two chats of one frame, and the state that main has not sent back yet.
describe("ChatSessionStore", () => {
  let store: ChatSessionStore;

  const texts = () =>
    Object.fromEntries(
      Object.entries(store.toJSON().sessions).map(([key, { messages }]) => [key, messages.map(({ text }) => text)]),
    );

  beforeEach(() => {
    store = ChatSessionStore.getInstanceOrCreate<ChatSessionStore>();
    store.save("cluster/a", chat("one"));
    store.save("cluster/b", chat("one"));
  });

  afterEach(() => ChatSessionStore.resetInstance());

  it("does not bring a deleted chat back when an older state arrives and another chat is saved", () => {
    const older = store.toJSON();

    store.delete("cluster/a");
    store.fromStore(older);
    store.save("cluster/b", chat("one", "two"));

    expect(texts()).toEqual({ "cluster/b": ["one", "two"] });
  });

  it("does not take a chat back to an older state when another chat is saved", () => {
    const older = store.toJSON();

    store.save("cluster/a", chat("one", "two"));
    store.fromStore(older);
    store.save("cluster/b", chat("one", "two"));

    expect(texts()).toEqual({ "cluster/a": ["one", "two"], "cluster/b": ["one", "two"] });
  });

  it("does not save a deleted chat again", () => {
    store.delete("cluster/a");
    store.save("cluster/a", chat("one", "late"));

    expect(texts()).toEqual({ "cluster/b": ["one"] });
  });

  it("takes the chats of other frames from the state that arrives", () => {
    store.fromStore({ sessions: { other: chat("theirs") } });

    expect(texts()).toEqual({ "cluster/a": ["one"], "cluster/b": ["one"], other: ["theirs"] });
  });
});
