import { makeObservable, observable, observableRef, runInAction, toJS } from "mobx";
import { BridgeRoute } from "../../../common/bridge/protocol";
import { MessageType } from "../../../common/objects/message-type";
import { ChatSessionStore } from "../../../common/store";
import { generateUuid } from "../../../common/utils/uuid";
import { postToBridge } from "../bridge/bridge-client";

import type { PersistedPermissionMode } from "../../../common/agent/permission-mode";
import type { MessageObject } from "../../../common/objects/message-object";
import type { TokenUsage } from "../../../common/service/token-usage";

/**
 * The chat of a cluster, as its frame has it, with the run in progress: an
 * answer of the agent or a compaction.
 *
 * It outlives the chat page, since a run goes on, and adds to the chat, while the
 * user is on another page of the cluster. The store has a copy, for the next
 * start, and is read only once: main sends every state of a store back to the
 * frame that wrote it, and an older one that arrives while an answer streams
 * would take the text since then away.
 */
export class ChatSession {
  readonly conversationId: string;
  messages: MessageObject[];
  tokenUsage: TokenUsage;
  lastInputTokens: number;
  // The mode of the chat while there is no `temporaryMode` in PreferencesStore.
  permissionMode: PersistedPermissionMode;
  // The largest single request of the last run, in tokens. Not saved.
  peakInputTokens = 0;
  // The conversation is being cleared in main.
  clearing = false;
  private controller: AbortController | null = null;

  constructor(
    private readonly store: ChatSessionStore,
    private readonly key: string,
  ) {
    this.conversationId = store.getConversationId(key) || generateUuid();
    this.messages = toJS(store.getMessages(key));
    this.tokenUsage = toJS(store.getTokenUsage(key));
    this.lastInputTokens = store.getLastInputTokens(key);
    this.permissionMode = store.getPermissionMode(key);
    makeObservable<ChatSession, "controller">(this, {
      messages: observableRef,
      tokenUsage: observableRef,
      lastInputTokens: observable,
      permissionMode: observable,
      peakInputTokens: observable,
      clearing: observable,
      controller: observableRef,
    });
  }

  get busy(): boolean {
    return this.controller !== null || this.clearing;
  }

  /** The chat ends with an approval request that has no answer. */
  get waitsForApproval(): boolean {
    const last = this.messages.at(-1);
    return last?.type === MessageType.INTERRUPT && typeof last.approved !== "boolean";
  }

  update(
    change: Partial<
      Pick<ChatSession, "messages" | "tokenUsage" | "lastInputTokens" | "permissionMode" | "peakInputTokens">
    >,
  ): void {
    runInAction(() => {
      Object.assign(this, change);
      const { conversationId, messages, tokenUsage, lastInputTokens, permissionMode } = this;
      this.store.save(this.key, { conversationId, messages, tokenUsage, lastInputTokens, permissionMode });
    });
  }

  /** Does the work as the run of the chat. Once its signal is aborted, it has to end without adding to the chat. */
  async perform(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    this.stop();
    const controller = new AbortController();
    this.setController(controller);
    try {
      await work(controller.signal);
    } finally {
      if (this.controller === controller) {
        this.setController(null);
      }
    }
  }

  stop(): void {
    this.controller?.abort();
    this.setController(null);
  }

  private setController(controller: AbortController | null) {
    runInAction(() => {
      this.controller = controller;
    });
  }
}

// By the store, so that the extension, when it is loaded again, reads its new one.
const sessions = new WeakMap<ChatSessionStore, Map<string, ChatSession>>();

export const getChatSession = (clusterId: string, tabId?: string): ChatSession => {
  const store = ChatSessionStore.getInstanceOrCreate<ChatSessionStore>();
  const ofStore = sessions.get(store) ?? new Map<string, ChatSession>();
  sessions.set(store, ofStore);
  const key = ChatSessionStore.chatKey(clusterId, tabId);
  const session = ofStore.get(key) ?? new ChatSession(store, key);
  ofStore.set(key, session);
  return session;
};

/** Ends the chat of a closed tab and forgets it, here and in main. */
export const deleteChatSession = async (clusterId: string, tabId: string): Promise<void> => {
  const store = ChatSessionStore.getInstanceOrCreate<ChatSessionStore>();
  const key = ChatSessionStore.chatKey(clusterId, tabId);
  const session = getChatSession(clusterId, tabId);
  session.stop();
  sessions.get(store)?.delete(key);
  store.delete(key);
  await postToBridge(BridgeRoute.clear, { clusterId, conversationId: session.conversationId });
};
