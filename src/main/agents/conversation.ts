// The stored conversation of an agent: a list of AI SDK model messages, plain
// JSON, which main keeps in `AgentStateStore` and re-sends with every request.
// Pure helpers, unit-tested directly.

import { approximateTokenCount } from "../../common/provider/token-estimate";

import type { ModelMessage, ToolApprovalResponse, ToolContent } from "ai";

import type { AgentRunInput, ApprovalRequest } from "../../common/bridge/protocol";
import type { HistoryMessageLike } from "../../common/service/session-compaction";

// The number of user turns kept in the stored conversation; an older turn,
// with its tool calls and results, is dropped when a new prompt is added.
export const HISTORY_TURNS = 5;

// What a denied tool call reports to the model.
export const DENIED_REASON = "The user denied the action";

// What an approved call reports that never ran, because the user sent a new
// prompt before answering the other approvals of its step.
export const NOT_RUN_REASON = "The action was not run: the user moved on before it started";

// What an approved call reports whose run was cut off.
export const INTERRUPTED_RESULT =
  "The run was interrupted while this action was running. It may or may not have been applied: check the current state before trying again.";

// A tool call of the conversation that waits on the user's approval.
export interface PendingApproval {
  approvalId: string;
  toolCallId: string;
  toolName: string;
  input: unknown;
}

// What the chat shows of a call that waits on an approval, before the
// conversation names the approval.
export type ApprovalDescription = Omit<ApprovalRequest, "approvalId">;

// Every approval request of the conversation, answered or not, with its call.
const approvalRequests = (messages: readonly ModelMessage[]): PendingApproval[] => {
  const toolCalls = new Map<string, { toolName: string; input: unknown }>();
  const requests: { approvalId: string; toolCallId: string }[] = [];
  for (const message of messages) {
    if (message.role === "assistant" && typeof message.content !== "string") {
      for (const part of message.content) {
        if (part.type === "tool-call") {
          toolCalls.set(part.toolCallId, { toolName: part.toolName, input: part.input });
        } else if (part.type === "tool-approval-request") {
          requests.push({ approvalId: part.approvalId, toolCallId: part.toolCallId });
        }
      }
    }
  }
  return requests.map(({ approvalId, toolCallId }) => ({
    approvalId,
    toolCallId,
    toolName: toolCalls.get(toolCallId)?.toolName ?? "",
    input: toolCalls.get(toolCallId)?.input,
  }));
};

/**
 * The approvals of the conversation that have no answer: approval requests of
 * the assistant without a response in a later tool message. A conversation
 * whose last run ended with an approval request has them, also after a restart,
 * since the requests are part of the stored messages.
 */
export const findPendingApprovals = (messages: readonly ModelMessage[]): PendingApproval[] => {
  const answered = new Set(
    messages.flatMap((message) =>
      message.role === "tool"
        ? message.content.flatMap((part) => (part.type === "tool-approval-response" ? [part.approvalId] : []))
        : [],
    ),
  );
  return approvalRequests(messages).filter(({ approvalId }) => !answered.has(approvalId));
};

// The conversation with a tool message for the given content: merged into the
// last message when it is a tool message, since the AI SDK reads the answers
// of the approvals from the last message only.
const withToolContent = (messages: readonly ModelMessage[], content: ToolContent): ModelMessage[] => {
  const last = messages.at(-1);
  if (last?.role === "tool") {
    return [...messages.slice(0, -1), { ...last, content: [...last.content, ...content] }];
  }
  return [...messages, { role: "tool", content }];
};

/**
 * The conversation with the user's answer to one pending approval. The calls of
 * a step run once all of its approvals are answered: an approved one runs, a
 * denied one reports the denial to the model.
 */
export const answerApproval = (
  messages: readonly ModelMessage[],
  { approvalId }: PendingApproval,
  approved: boolean,
): ModelMessage[] => {
  const response: ToolApprovalResponse = {
    type: "tool-approval-response",
    approvalId,
    approved,
    ...(approved ? {} : { reason: DENIED_REASON }),
  };
  return withToolContent(messages, [response]);
};

/**
 * The place of the first pending approval among those of its step, for the
 * question the user sees: the calls of one step are asked about one by one.
 */
export const approvalPosition = (messages: readonly ModelMessage[]): { index: number; total: number } => {
  const pending = findPendingApprovals(messages).length;
  const total =
    messages
      .map((message) =>
        message.role === "assistant" && typeof message.content !== "string"
          ? message.content.filter((part) => part.type === "tool-approval-request" && !part.isAutomatic).length
          : 0,
      )
      .findLast((count) => count > 0) ?? 0;
  return { index: total - pending + 1, total };
};

/**
 * The conversation with every tool call that waited on an approval closed with a
 * result, for a new prompt that comes instead of an answer: a provider refuses
 * a tool call without a result, and the AI SDK reads the answers only from the
 * last message, which is the new prompt.
 *
 * An approval without an answer is denied. An approved call without a result
 * either never ran, because another approval of its step was still open, or was
 * cut off while it ran, and then nobody knows whether it changed the cluster.
 */
export const closeUnfinishedCalls = (messages: readonly ModelMessage[]): ModelMessage[] => {
  const pending = findPendingApprovals(messages);
  const responses = new Map<string, boolean>();
  const finished = new Set<string>();
  for (const message of messages) {
    if (typeof message.content === "string") {
      continue;
    }
    for (const part of message.content) {
      if (part.type === "tool-approval-response") {
        responses.set(part.approvalId, part.approved);
      } else if (part.type === "tool-result") {
        finished.add(part.toolCallId);
      }
    }
  }
  const content = approvalRequests(messages)
    .filter(({ toolCallId }) => !finished.has(toolCallId))
    .flatMap(({ approvalId, toolCallId, toolName }): ToolContent => {
      const result = { type: "tool-result" as const, toolCallId, toolName };
      const approved = responses.get(approvalId);
      if (approved === undefined) {
        return [
          { type: "tool-approval-response", approvalId, approved: false, reason: DENIED_REASON },
          { ...result, output: { type: "execution-denied", reason: DENIED_REASON } },
        ];
      }
      if (!approved) {
        return [{ ...result, output: { type: "execution-denied", reason: DENIED_REASON } }];
      }
      return [
        {
          ...result,
          output:
            pending.length > 0
              ? { type: "execution-denied", reason: NOT_RUN_REASON }
              : { type: "error-text", value: INTERRUPTED_RESULT },
        },
      ];
    });
  return content.length > 0 ? withToolContent(messages, content) : [...messages];
};

/**
 * The conversation that the answer to an approval continues, or `undefined` when
 * there is nothing to answer: after a clear, or once the turn is complete.
 *
 * An answer can come twice, when the run after it failed and the user retries
 * it. The second one approves nothing: the run asks about the next approval, or
 * goes on from the results of the calls, and a call without a result is reported
 * as interrupted rather than run again.
 */
export const resumeConversation = (
  messages: readonly ModelMessage[],
  approvalId: string,
  approved: boolean,
): ModelMessage[] | undefined => {
  const pending = findPendingApprovals(messages);
  const answered = pending.find((approval) => approval.approvalId === approvalId);
  if (answered) {
    return answerApproval(messages, answered, approved);
  }
  if (!approvalRequests(messages).some((approval) => approval.approvalId === approvalId)) {
    return undefined;
  }
  if (pending.length > 0) {
    return [...messages];
  }
  return messages.at(-1)?.role === "tool" ? closeUnfinishedCalls(messages) : undefined;
};

/**
 * The conversation from the start of its last `turns` user turns, so that a
 * tool call is never kept without its result.
 */
export const trimHistory = (messages: readonly ModelMessage[], turns = HISTORY_TURNS): ModelMessage[] => {
  let seen = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index]?.role === "user") {
      seen += 1;
      if (seen === turns) {
        return messages.slice(index);
      }
    }
  }
  return [...messages];
};

/**
 * The user messages of a prompt. When the session was just compacted, the
 * summary comes first, so the agent keeps the earlier context although the
 * stored conversation was replaced.
 */
export const promptMessages = (input: Extract<AgentRunInput, { kind: "message" }>): ModelMessage[] => [
  ...(input.summary
    ? [{ role: "user" as const, content: `Summary of the earlier (compacted) conversation:\n${input.summary}` }]
    : []),
  { role: "user", content: input.text },
];

// The text of a part that the next request re-sends: the text, the input of a
// tool call and the output of a tool result. Reasoning is left out.
const partText = (part: { type: string } & Record<string, unknown>): string => {
  switch (part.type) {
    case "text":
      return typeof part.text === "string" ? part.text : "";
    case "tool-call":
      return JSON.stringify(part.input ?? {});
    case "tool-result": {
      const output = part.output as { type?: string; value?: unknown } | undefined;
      if (output?.value === undefined) {
        return "";
      }
      return typeof output.value === "string" ? output.value : JSON.stringify(output.value);
    }
    default:
      return "";
  }
};

export const messageText = (message: ModelMessage): string =>
  typeof message.content === "string"
    ? message.content
    : message.content.map((part) => partText(part as { type: string } & Record<string, unknown>)).join("");

/** The approximate token count of the conversation that the next request re-sends. */
export const approximateConversationTokens = (messages: readonly ModelMessage[]): number =>
  messages.reduce((sum, message) => sum + approximateTokenCount(messageText(message)), 0);

/** The conversation as plain-text turns, for the summary of a compaction. */
export const toHistoryMessages = (messages: readonly ModelMessage[]): HistoryMessageLike[] =>
  messages.map((message) => ({ role: message.role, content: messageText(message) }));
