import * as MobxReact from "mobx-react";
import * as React from "react";

const { observer } = MobxReact;
const { createContext, useContext, useEffect, useState } = React;

import { isPersistedMode, type PermissionMode } from "../../common/agent/permission-mode";
import { BridgeRoute } from "../../common/bridge/protocol";
import { MessageType } from "../../common/objects/message-type";
import { modelKey } from "../../common/provider/model-list";
import {
  computeSessionCost,
  formatCost,
  isOverCostLimit,
  type ModelPricingMap,
} from "../../common/provider/model-pricing";
import { resolveMaxInputTokens } from "../../common/service/session-compaction";
import { emptyTokenUsage, addTokenUsage as sumTokenUsage, type TokenUsage } from "../../common/service/token-usage";
import { PreferencesStore } from "../../common/store";
import { getFromBridge, postToBridge } from "../business/bridge/bridge-client";
import { getActiveClusterId } from "../business/cluster/active-cluster";
import { getNoticeMessage, getTextMessage } from "../business/objects/message-object-provider";
import { getChatSession } from "../business/service/chat-session";
import useLog from "../utils/logger/logger-service";

import type { Renderer } from "@freelensapp/extensions";

import type {
  CompactRequest,
  CompactResponse,
  ContextResponse,
  ContextSizeResponse,
  ModelPricingResponse,
  ToolDescription,
  ToolResultView,
  ToolsResponse,
} from "../../common/bridge/protocol";
import type { MessageObject, ToolCall } from "../../common/objects/message-object";

export interface AppContextType {
  // The cluster of this frame, sent with every request to the agents.
  clusterId: string;
  // The dock tab of the chat; none for the chat of the page.
  tabId?: string;
  selectedModel: string;
  mcpEnabled: boolean;
  mcpConfiguration: string;
  // What the agent asks about before it runs.
  permissionMode: PermissionMode;
  // The mode as it is now, for a run in progress: `permissionMode` is the one of
  // the render that started it.
  getPermissionMode: () => PermissionMode;
  conversationId: string;
  // A run of the agent or a compaction is in progress, or the chat is
  // being cleared.
  isLoading: boolean;
  // Does the work as the run of the chat, and stops it; see `ChatSession`.
  performRun: (work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  stopRun: () => void;
  // The last approval request of the chat that has no answer yet.
  pendingApproval: MessageObject | undefined;
  chatMessages: MessageObject[];
  tokenUsage: TokenUsage;
  // Estimated USD cost of this session for the selected model, undefined when no
  // price is known. Resets with the token counter when the chat is cleared.
  sessionCost: number | undefined;
  // Approximate size of the persisted conversation that the next prompt re-sends
  // (parent-thread messages, ~4 chars/token). Drives the capacity indicator and
  // the compaction decision; updated live as the run progresses.
  lastInputTokens: number;
  // Largest single LLM call's input tokens in the last run - a transient
  // intra-turn spike shown only in the context dialog, never used to size the
  // gauge or trigger compaction.
  lastPeakInputTokens: number;
  addTokenUsage: (usage: TokenUsage) => void;
  setLastInputTokens: (lastInputTokens: number) => void;
  setLastPeakInputTokens: (lastPeakInputTokens: number) => void;
  // Max input tokens for the selected model from the fetched pricing data,
  // falling back to a conservative default for unknown models.
  getMaxInputTokens: () => number;
  // Whether that is the limit of the model, not the default.
  isMaxInputTokensKnown: boolean;
  // Has main replace the conversation of the agent with a summary of it.
  // `dropOnFailure`: see `CompactRequest`.
  compactSession: (dropOnFailure: boolean, signal: AbortSignal) => Promise<void>;
  setPermissionMode: (permissionMode: PermissionMode) => void;
  addMessage: (message: MessageObject) => void;
  removeMessage: (messageId: string) => void;
  removeErrorMessages: () => void;
  updateLastMessage: (newText: string) => void;
  finishToolCall: (result: ToolResultView) => void;
  // Marks the calls that no result will come for.
  stopToolCalls: () => void;
  updateLastMessageReasoning: (newText: string) => void;
  clearChat: () => Promise<void>;
  changeInterruptStatus: (id: string, status: boolean) => void;
  getAvailableTools: () => Promise<ToolDescription[]>;
  // What fills the context of the model, from the conversation in main.
  getContext: () => Promise<ContextResponse>;
  // Opens this extension's preferences tab, in the root frame.
  navigateToPreferences: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export interface ApplicationContextProviderProps {
  extension: Renderer.LensExtension;
  tabId?: string;
  children: React.ReactNode;
}

export const ApplicationContextProvider = observer(
  ({ extension, tabId, children }: ApplicationContextProviderProps) => {
    const { log } = useLog("useChatService");
    const [preferencesStore, _setPreferencesStore] = useState<PreferencesStore>(
      PreferencesStore.getInstanceOrCreate<PreferencesStore>(),
    );
    // Resolved once: this cluster frame belongs to exactly one cluster for its
    // whole lifetime. All durable session data (transcript, conversation thread,
    // agent checkpoints) is keyed by this id so each cluster keeps its own chat.
    const [clusterId] = useState<string>(() => getActiveClusterId());
    const [session] = useState(() => getChatSession(clusterId, tabId));
    const { conversationId, messages: chatMessages, tokenUsage } = session;
    // `modelKey()` => pricing, fetched on start and whenever the model list or
    // endpoint changes. Used to estimate the per-session cost shown by the UI.
    const [modelPricing, _setModelPricing] = useState<ModelPricingMap>({});

    // Fetch model pricing from main on start and whenever the model list, the
    // endpoint, or the bridge changes. Best-effort: failures leave the map empty
    // and the cost is hidden.
    const modelsKey = preferencesStore.offeredModels.map(modelKey).join(",");
    useEffect(() => {
      if (preferencesStore.aiProxyPort === null) {
        return;
      }
      let cancelled = false;
      getFromBridge<ModelPricingResponse>(BridgeRoute.modelPricing)
        .then((pricing) => {
          if (!cancelled) {
            _setModelPricing(pricing);
          }
        })
        .catch((error) => log.debug("Failed to fetch model pricing: ", error));
      return () => {
        cancelled = true;
      };
    }, [modelsKey, preferencesStore.openAIBaseUrl, preferencesStore.aiProxyPort]);

    // The context the model was loaded with, when main knows it. Asked for again after
    // each run, as the first request is what loads a local model.
    const [contextSize, setContextSize] = useState<number>();
    const selectedKey = preferencesStore.selection && modelKey(preferencesStore.selection);
    useEffect(() => {
      if (preferencesStore.aiProxyPort === null) {
        return;
      }
      let cancelled = false;
      getFromBridge<ContextSizeResponse>(BridgeRoute.contextSize)
        .then((response) => !cancelled && setContextSize(response.contextSize))
        .catch((error) => log.debug("Failed to fetch the context size: ", error));
      return () => {
        cancelled = true;
      };
    }, [
      selectedKey,
      preferencesStore.openAIBaseUrl,
      preferencesStore.openAIContextSize,
      preferencesStore.aiProxyPort,
      session.busy,
    ]);

    // Marks the tab of the chat with a dot when a run ends without the user having stopped
    // it. The host leaves the dot out for a tab the user sees, and removes it once they do.
    const performRun = (work: (signal: AbortSignal) => Promise<void>) =>
      session.perform(async (signal) => {
        await work(signal);
        if (tabId && !signal.aborted) {
          const needsUser = session.waitsForApproval || session.messages.at(-1)?.error;
          extension.notifyDockTab(tabId, { level: needsUser ? "error" : "info" });
        }
      });

    const updateMessages = (update: (messages: MessageObject[]) => MessageObject[]) =>
      session.update({ messages: update(session.messages) });

    const addMessage = (message: MessageObject) => updateMessages((messages) => [...messages, message]);

    const removeMessage = (messageId: string) =>
      updateMessages((messages) => messages.filter((message) => message.messageId !== messageId));

    // Drop any error messages still in the transcript. Called when the user takes
    // a fresh action (sends a new prompt) so a stale "Retry" button does not
    // linger once the conversation has moved on.
    const removeErrorMessages = () => updateMessages((messages) => messages.filter((message) => !message.error));

    // Continues the agent message at the end of the transcript, or starts one when
    // the last entry is the user's message, a tool call, an approval request or a
    // notice.
    const continuesAgentMessage = () => {
      const last = session.messages.at(-1);
      return last?.type === MessageType.MESSAGE && !last.sent && !last.notice && !last.error;
    };

    const updateAgentMessage = (update: (message: MessageObject) => MessageObject) =>
      updateMessages((messages) =>
        continuesAgentMessage()
          ? [...messages.slice(0, -1), update(messages.at(-1)!)]
          : [...messages, update(getTextMessage("", false))],
      );

    const updateLastMessage = (newText: string) => {
      // The blank lines between the parts of a run start no message.
      if (newText.trim() || continuesAgentMessage()) {
        updateAgentMessage((message) => ({ ...message, text: message.text + newText }));
      }
    };

    const updateToolCalls = (update: (call: ToolCall) => ToolCall) =>
      updateMessages((messages) =>
        messages.map((message) => (message.toolCall ? { ...message, toolCall: update(message.toolCall) } : message)),
      );

    const finishToolCall = ({ callId, result, outcome }: ToolResultView) =>
      updateToolCalls((call) => (call.callId === callId ? { ...call, result, outcome } : call));

    const stopToolCalls = () => updateToolCalls((call) => (call.outcome ? call : { ...call, outcome: "stopped" }));

    const updateLastMessageReasoning = (newText: string) =>
      updateAgentMessage((message) => ({ ...message, reasoning: (message.reasoning ?? "") + newText }));

    const setLastInputTokens = (lastInputTokens: number) => session.update({ lastInputTokens });

    const setLastPeakInputTokens = (peakInputTokens: number) => session.update({ peakInputTokens });

    const { selection } = preferencesStore;
    const selectedPricing = selection && modelPricing[modelKey(selection)];

    // Tells once that the chat has reached its cost limit: with the usage that takes it
    // there. The agent goes on, as a run cut off between two changes is worse.
    const addTokenUsage = (usage: TokenUsage) => {
      const tokenUsage = sumTokenUsage(session.tokenUsage, usage);
      if (selectedPricing) {
        const limit = preferencesStore.sessionCostLimit;
        const cost = computeSessionCost(tokenUsage, selectedPricing);
        if (
          isOverCostLimit(cost, limit) &&
          !isOverCostLimit(computeSessionCost(session.tokenUsage, selectedPricing), limit)
        ) {
          addMessage(
            getNoticeMessage(
              `This chat has cost about ${formatCost(cost)} and reached its limit of ${formatCost(limit)}. The agent goes on.`,
            ),
          );
        }
      }
      session.update({ tokenUsage });
    };

    // Max input tokens for the selected model: the context it was loaded with, else the
    // limit of the pricing data already fetched for the cost estimate. Falls back to a conservative default for
    // models with no known limit.
    const getMaxInputTokens = (): number => contextSize ?? resolveMaxInputTokens(selectedPricing);

    const compactSession = async (dropOnFailure: boolean, signal: AbortSignal): Promise<void> => {
      const request: CompactRequest = { clusterId, conversationId, dropOnFailure };
      const { contextTokens } = await postToBridge<CompactResponse>(BridgeRoute.compact, request, signal);
      session.update({ lastInputTokens: contextTokens, peakInputTokens: 0 });
    };

    // Main wipes the conversations of the agents of this cluster too, so that a
    // restart right after a clear does not bring them back.
    const clearChat = async () => {
      session.stop();
      session.clearing = true;
      session.update({ messages: [], tokenUsage: emptyTokenUsage(), lastInputTokens: 0, peakInputTokens: 0 });
      try {
        await postToBridge(BridgeRoute.clear, { clusterId, conversationId });
      } catch (error) {
        log.error("Failed to clear the agent history: ", error);
      } finally {
        session.clearing = false;
      }
    };

    const getAvailableTools = async () => (await getFromBridge<ToolsResponse>(BridgeRoute.tools, { clusterId })).tools;

    const getContext = () => getFromBridge<ContextResponse>(BridgeRoute.context, { clusterId, conversationId });

    // The chat runs in the cluster frame and the preferences live in the root
    // frame; `navigateToPreferences()` reaches the root frame from here, which
    // `Renderer.Navigation.navigate` cannot.
    const navigateToPreferences = () => extension.navigateToPreferences();

    const getPermissionMode = () => preferencesStore.temporaryMode ?? session.permissionMode;

    const setPermissionMode = (permissionMode: PermissionMode) => {
      const persisted = isPersistedMode(permissionMode);
      preferencesStore.temporaryMode = persisted ? null : permissionMode;
      session.update({ permissionMode: persisted ? permissionMode : "manual" });
    };

    const sessionCost = selectedPricing ? computeSessionCost(tokenUsage, selectedPricing) : undefined;

    const changeInterruptStatus = (id: string, status: boolean) =>
      updateMessages((messages) =>
        messages.map((message) => (message.messageId === id ? { ...message, approved: status } : message)),
      );

    // A prompt sent after the request has denied it in main.
    const lastRequest = chatMessages.findLastIndex(({ type }) => type === MessageType.INTERRUPT);
    const pendingApproval =
      typeof chatMessages[lastRequest]?.approved === "boolean" ||
      chatMessages.slice(lastRequest).some(({ sent, type }) => sent && type === MessageType.MESSAGE)
        ? undefined
        : chatMessages[lastRequest];

    return (
      <AppContext.Provider
        value={{
          clusterId,
          tabId,
          selectedModel: selection?.name ?? "",
          mcpEnabled: preferencesStore.mcpEnabled,
          mcpConfiguration: preferencesStore.mcpConfiguration,
          permissionMode: getPermissionMode(),
          getPermissionMode,
          conversationId,
          isLoading: session.busy,
          performRun,
          stopRun: () => session.stop(),
          pendingApproval,
          chatMessages,
          tokenUsage,
          sessionCost,
          lastInputTokens: session.lastInputTokens,
          lastPeakInputTokens: session.peakInputTokens,
          addTokenUsage,
          setLastInputTokens,
          setLastPeakInputTokens,
          getMaxInputTokens,
          isMaxInputTokensKnown: contextSize !== undefined || selectedPricing?.maxInputTokens !== undefined,
          compactSession,
          setPermissionMode,
          addMessage,
          removeMessage,
          removeErrorMessages,
          updateLastMessage,
          finishToolCall,
          stopToolCalls,
          updateLastMessageReasoning,
          clearChat,
          changeInterruptStatus,
          getAvailableTools,
          getContext,
          navigateToPreferences,
        }}
      >
        {children}
      </AppContext.Provider>
    );
  },
);

export const useApplicationStatusStore = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApplicationStatusStore must be used within ApplicationContextProvider");
  return context;
};
