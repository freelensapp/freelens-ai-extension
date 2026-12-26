import {
  type AgentRunEvent,
  type AgentRunInput,
  BridgeErrorCode,
  BridgeRoute,
  type ExplainEvent,
} from "../../../common/bridge/protocol";
import { MessageType } from "../../../common/objects/message-type";
import { approximateTokenCount } from "../../../common/provider/token-estimate";
import { estimateNextPromptTokens, shouldCompactSession } from "../../../common/service/session-compaction";
import { useApplicationStatusStore } from "../../context/application-context";
import useLog from "../../utils/logger/logger-service";
import { streamFromBridge } from "../bridge/bridge-client";
import { getNamespaceView } from "../cluster/namespace-view";
import {
  getErrorMessage,
  getExplainMessage,
  getInterruptMessage,
  getNoticeMessage,
  getToolMessage,
} from "../objects/message-object-provider";

import type { MessageObject, RetryContext } from "../../../common/objects/message-object";

// The message of an error of the bridge or of a run. Main already words the
// errors of the model endpoint; see src/main/agents/describe-error.ts.
const getReadableErrorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

// Shown when the bridge ends a stream with `cancelled`: the extension stopped,
// or reloaded, in main before the answer was complete. An expected end, so it
// is a note rather than an error with a "Retry" button.
export const CANCELLED_NOTICE = "Stopped: the extension was stopped or reloaded before the answer was complete.";

// Shown when the user stopped the run.
export const STOPPED_NOTICE = "Stopped";

const useChatService = () => {
  const { log } = useLog("useChatService");
  const applicationStatusStore = useApplicationStatusStore();

  const _sendMessage = (message: MessageObject) => {
    applicationStatusStore.addMessage(message);
  };

  // A fresh user action supersedes any earlier failure: its error message, with
  // the "Retry" button, goes.
  const startRun = (work: (signal: AbortSignal) => Promise<void>) => {
    applicationStatusStore.removeErrorMessages();
    void applicationStatusStore.performRun(work);
  };

  // A new prompt denies in main an approval that still waits, and no result comes
  // for a call that has none by then.
  const denyPendingApproval = () => {
    const { pendingApproval } = applicationStatusStore;
    if (pendingApproval) {
      applicationStatusStore.changeInterruptStatus(pendingApproval.messageId, false);
    }
    applicationStatusStore.stopToolCalls();
  };

  const sendMessageToAgent = (message: MessageObject) => {
    log.debug("Send message to agent: ", message);
    if (message.type === MessageType.EXPLAIN) {
      _sendMessage(message);
      startRun((signal) => analyzeEvent(message, signal));
      return;
    }
    denyPendingApproval();
    _sendMessage(message);
    startRun(async (signal) => {
      await _maybeCompactBeforeSend(message.text, signal);
      if (!signal.aborted) {
        await runAgent({ kind: "message", text: message.text }, { kind: "message", text: message.text }, signal);
      }
    });
  };

  // Estimate the next prompt's input tokens from the previous response and the
  // new message, and compact the session first when that reaches the threshold
  // (90%) of the selected model's max input tokens.
  const _maybeCompactBeforeSend = async (text: string, signal: AbortSignal): Promise<void> => {
    const estimate = estimateNextPromptTokens(applicationStatusStore.lastInputTokens, approximateTokenCount(text));
    if (!shouldCompactSession(estimate, applicationStatusStore.getMaxInputTokens())) {
      return;
    }
    log.debug("Next prompt approaches the input token limit, compacting session first");
    try {
      await applicationStatusStore.compactSession(true, signal);
      _sendMessage(getNoticeMessage("Conversation compacted automatically to save context"));
    } catch (error) {
      if (!signal.aborted) {
        log.error("Failed to compact session: ", error);
      }
    }
  };

  /** Compacts the conversation because the user asked for it. */
  const compact = () =>
    startRun(async (signal) => {
      try {
        await applicationStatusStore.compactSession(false, signal);
        _sendMessage(getNoticeMessage("Conversation compacted manually"));
      } catch (error) {
        if (!signal.aborted) {
          log.error("Failed to compact session: ", error);
          _sendMessage(getErrorMessage(`Could not compact the conversation: ${getReadableErrorMessage(error)}`));
        }
      }
    });

  /** Stops the run in progress, or denies the approval that waits, without an answer of the agent. */
  const stop = () => {
    applicationStatusStore.stopRun();
    denyPendingApproval();
    _sendMessage(getNoticeMessage(STOPPED_NOTICE));
  };

  // Re-run the query behind an error message, which goes with its "Retry"
  // button. The original user prompt is already in the history, so retrying must
  // not re-add it.
  const retry = ({ retryContext }: MessageObject) => {
    if (!retryContext) {
      return;
    }
    const { kind, text, approvalId } = retryContext;
    startRun((signal) => {
      if (kind === "explain") return analyzeEvent(getExplainMessage(text), signal);
      if (kind === "resume") return answerApproval(text, approvalId, signal);
      return runAgent({ kind, text }, retryContext, signal);
    });
  };

  // Resume a paused run with the answer picked on the approval card
  // ("yes"/"no"). The answer is not added to the transcript, where the card
  // shows it.
  const resumeInterrupt = (option: string, approvalId?: string) =>
    startRun((signal) => answerApproval(option, approvalId, signal));

  const changeInterruptStatus = (id: string, status: boolean) => {
    applicationStatusStore.changeInterruptStatus(id, status);
  };

  const analyzeEvent = async (lastMessage: MessageObject, signal: AbortSignal) => {
    try {
      const events = streamFromBridge<ExplainEvent>(
        BridgeRoute.explain,
        {
          clusterId: applicationStatusStore.clusterId,
          conversationId: applicationStatusStore.conversationId,
          text: lastMessage.text,
        },
        signal,
      );
      for await (const event of events) {
        if (signal.aborted) {
          return;
        }
        if (event.type === "text") {
          applicationStatusStore.updateLastMessage(event.text);
        } else if (event.type === "usage") {
          applicationStatusStore.addTokenUsage(event.tokenUsage);
        } else if (event.type === "context") {
          applicationStatusStore.setLastInputTokens(applicationStatusStore.lastInputTokens + event.addedTokens);
        } else if (event.type === "error") {
          throw new Error(event.error.message);
        } else if (event.type === "cancelled") {
          log.info("AI analysis stopped: the extension stopped");
          _sendMessage(getNoticeMessage(CANCELLED_NOTICE));
        }
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      log.error("Error in AI analysis: ", error);
      _sendMessage(
        getErrorMessage(`Error in AI analysis: ${getReadableErrorMessage(error)}`, {
          kind: "explain",
          text: lastMessage.text,
        }),
      );
    }
  };

  // Answers one approval of the conversation. A message stored without the name
  // of its approval has none left in main, which refuses the answer.
  const answerApproval = (answer: string, approvalId = "unknown", signal: AbortSignal): Promise<void> =>
    runAgent({ kind: "resume", answer, approvalId }, { kind: "resume", text: answer, approvalId }, signal);

  const runAgent = async (input: AgentRunInput, retryContext: RetryContext, signal: AbortSignal) => {
    try {
      const events = streamFromBridge<AgentRunEvent>(
        BridgeRoute.run,
        {
          clusterId: applicationStatusStore.clusterId,
          conversationId: applicationStatusStore.conversationId,
          input,
          namespaces: getNamespaceView(),
        },
        signal,
      );
      let autoApprovedId: string | undefined;
      let cancelled = false;
      for await (const event of events) {
        if (signal.aborted) {
          return;
        }
        switch (event.type) {
          case "text":
            applicationStatusStore.updateLastMessage(event.text);
            break;
          // Reasoning deltas update the message's separate reasoning field
          // rather than its visible answer text.
          case "reasoning":
            applicationStatusStore.updateLastMessageReasoning(event.reasoning);
            break;
          case "tool-call":
            _sendMessage(getToolMessage(event.call));
            break;
          case "tool-result":
            applicationStatusStore.finishToolCall(event.result);
            break;
          // Token usage deltas are summed into the per-session counter (and the
          // cost derived from it) shown next to the model list. Emitted live per
          // completed LLM call, so the counter and cost move during a turn; a
          // negative delta on a transient-error retry rolls back the failed
          // attempt's contribution.
          case "usage":
            applicationStatusStore.addTokenUsage(event.tokenUsage);
            break;
          case "notice":
            _sendMessage(getNoticeMessage(event.text));
            break;
          // Persisted-context size: record what the next prompt re-sends so the
          // next send can decide whether to compact before reaching the model's
          // input token limit, and update the capacity indicator live. The peak
          // is kept only for the indicator tooltip.
          case "context":
            applicationStatusStore.setLastInputTokens(event.contextTokens);
            applicationStatusStore.setLastPeakInputTokens(event.peakInputTokens);
            break;
          case "interrupt": {
            log.debug("Approval interrupt received: ", event.value);
            const interruptMessage = getInterruptMessage(event.value);
            if (event.value.automaticModes.includes(applicationStatusStore.getPermissionMode())) {
              log.debug("The permission mode approves the action without asking");
              interruptMessage.approved = true;
              interruptMessage.automatic = true;
              autoApprovedId = event.value.approvalId;
            }
            _sendMessage(interruptMessage);
            break;
          }
          case "error":
            if (event.error.code === BridgeErrorCode.noPendingApproval) {
              // Main has no approval to answer, after a clear for one: the
              // next message is a new prompt, and a retry of this answer would
              // be refused the same way, so the error offers none.
              log.warn("No pending approval to answer, the next message is a new prompt");
              _sendMessage(getErrorMessage(`Error while running Freelens Agent: ${event.error.message}`));
              return;
            }
            throw new Error(event.error.message);
          case "done":
            break;
          // The bridge closed before the run ended, because the extension
          // stopped or reloaded in main; the run is cancelled there.
          case "cancelled":
            cancelled = true;
            break;
        }
      }
      if (cancelled) {
        log.info("Freelens Agent stopped: the extension stopped");
        applicationStatusStore.stopToolCalls();
        _sendMessage(getNoticeMessage(CANCELLED_NOTICE));
      } else if (autoApprovedId) {
        await answerApproval("yes", autoApprovedId, signal);
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      log.error("Error while running Freelens Agent: ", error);
      applicationStatusStore.stopToolCalls();
      _sendMessage(
        getErrorMessage(`Error while running Freelens Agent: ${getReadableErrorMessage(error)}`, retryContext),
      );
    }
  };

  return { sendMessageToAgent, resumeInterrupt, changeInterruptStatus, retry, compact, stop };
};

export default useChatService;
