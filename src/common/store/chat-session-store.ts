import { Common } from "@freelensapp/extensions";
import { makeObservable, observable, toJS } from "mobx";
import { isPersistedMode, type PersistedPermissionMode } from "../agent/permission-mode";
import { emptyTokenUsage, type TokenUsage } from "../service/token-usage";

import type { MessageObject } from "../objects/message-object";

export interface ChatSession {
  // The rendered chat transcript and the conversation id that ties it to the
  // agent's stored conversation. Both make up the durable "session".
  messages: MessageObject[];
  conversationId: string;
  // Running token totals for this session, summed across every model turn.
  // Reset when the session is cleared.
  tokenUsage: TokenUsage;
  // Approximate size of the persisted conversation that the next prompt re-sends
  // (parent-thread messages, ~4 chars/token) - what drives the capacity
  // indicator and the compaction decision. Reset when the session is cleared or
  // compacted.
  lastInputTokens: number;
  // What the agent asks about; a clear of the chat keeps it.
  permissionMode?: PersistedPermissionMode;
}

export interface ChatSessionModel {
  // One chat session per cluster, keyed by the cluster id. The store is backed
  // by a single host-managed JSON file shared across every cluster frame, so the
  // transcript and conversation thread are kept apart by this key rather than
  // every cluster sharing one session.
  sessions: Record<string, ChatSession>;
}

const emptySession = (): ChatSession => ({
  messages: [],
  conversationId: "",
  tokenUsage: emptyTokenUsage(),
  lastInputTokens: 0,
});

/**
 * Durable, host-managed persistence for the rendered chat sessions (the
 * transcript shown in the UI and its conversation id), one per cluster. This is
 * the Freelens-native place to store extension state: the host writes it to a
 * JSON file in the extension's data directory, so it survives an application
 * restart.
 *
 * The transcript previously lived in `window.localStorage`, which is not
 * durable across restarts in the Freelens renderer: the model-side conversation
 * (persisted via `AgentStateStore`, an `ExtensionStore`) came back after a
 * restart while the chat HTML did not. Backing the transcript with the same
 * host-managed mechanism keeps the two in sync.
 *
 * Sessions are keyed by cluster id so switching clusters shows that cluster's
 * own chat rather than a single shared one.
 */
export class ChatSessionStore extends Common.Store.ExtensionStore<ChatSessionModel> {
  sessions: Record<string, ChatSession> = {};
  // The chats that this process saved, and as null those that it deleted. Main sends
  // every state back to the frame that wrote it, so an older one can arrive after a
  // later change, and the next save of any chat would write it over that change.
  private readonly own = new Map<string, ChatSession | null>();

  constructor() {
    super({
      configName: "freelens-ai-chat-session-store",
      defaults: {
        sessions: {},
      },
    });
    // Explicit annotation form instead of `@observable` decorators; see the
    // note in preferences-store.ts for why decorators do not work here.
    makeObservable(this, {
      sessions: observable,
    });
  }

  private session(clusterId: string): ChatSession {
    return this.sessions[clusterId] ?? emptySession();
  }

  /** The key of a chat: the one of the page has the id of the cluster, one in a dock tab the id of the tab too. */
  static chatKey(clusterId: string, tabId?: string): string {
    return tabId ? `${clusterId}/${tabId}` : clusterId;
  }

  /** The dock tabs of the cluster that have a chat. */
  getTabIds(clusterId: string): string[] {
    const prefix = `${clusterId}/`;
    return Object.keys(this.sessions).flatMap((key) => (key.startsWith(prefix) ? [key.slice(prefix.length)] : []));
  }

  /** Deletes a chat for good: a run that ends later does not save it again. */
  delete(key: string): void {
    this.own.set(key, null);
    this.sessions = this.withOwn(this.sessions);
  }

  private withOwn(sessions: Record<string, ChatSession>): Record<string, ChatSession> {
    const merged = { ...sessions };
    for (const [key, session] of this.own) {
      if (session) merged[key] = session;
      else delete merged[key];
    }
    return merged;
  }

  getMessages(clusterId: string): MessageObject[] {
    return this.session(clusterId).messages;
  }

  getConversationId(clusterId: string): string {
    return this.session(clusterId).conversationId;
  }

  getTokenUsage(clusterId: string): TokenUsage {
    return this.session(clusterId).tokenUsage ?? emptyTokenUsage();
  }

  getLastInputTokens(clusterId: string): number {
    return this.session(clusterId).lastInputTokens ?? 0;
  }

  /** Saves the chat, all of it at once: the renderer has the state, and the store the copy. */
  save(clusterId: string, session: ChatSession): void {
    if (this.own.get(clusterId) === null) return;
    this.own.set(clusterId, session);
    // A new map, so that MobX sees a change and the host persists it.
    this.sessions = this.withOwn(this.sessions);
  }

  getPermissionMode(clusterId: string): PersistedPermissionMode {
    const { permissionMode } = this.session(clusterId);
    return isPersistedMode(permissionMode) ? permissionMode : "manual";
  }

  fromStore(model: ChatSessionModel): void {
    this.sessions = this.withOwn(model.sessions ?? {});
  }

  toJSON(): ChatSessionModel {
    // `messages` is an observable array; the host persists this value by sending
    // it over IPC, which structure-clones it. A live MobX proxy cannot be
    // cloned ("An object could not be cloned"), so convert it to a plain array
    // with `toJS` before returning. See preferences-store.ts for the same note.
    const sessions: Record<string, ChatSession> = {};
    for (const [clusterId, session] of Object.entries(this.sessions)) {
      sessions[clusterId] = {
        messages: toJS(session.messages),
        conversationId: session.conversationId,
        tokenUsage: toJS(session.tokenUsage) ?? emptyTokenUsage(),
        lastInputTokens: session.lastInputTokens ?? 0,
        ...(session.permissionMode ? { permissionMode: session.permissionMode } : {}),
      };
    }
    return { sessions };
  }
}
