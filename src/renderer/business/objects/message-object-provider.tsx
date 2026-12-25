import { MessageType } from "../../../common/objects/message-type";
import { generateUuid } from "../../../common/utils/uuid";

import type { ApprovalRequest, ToolCallView } from "../../../common/bridge/protocol";
import type { MessageObject, RetryContext } from "../../../common/objects/message-object";

export function getTextMessage(message: string, sent: boolean): MessageObject {
  return {
    messageId: generateUuid(),
    type: MessageType.MESSAGE,
    text: message,
    sent: sent,
  };
}

// Error message shown after a failed agent run. A `retryContext` lets the chat
// offer a "Retry" button that re-runs the original query; without one, a retry
// could not succeed and the error offers none.
export function getErrorMessage(message: string, retryContext?: RetryContext): MessageObject {
  return {
    messageId: generateUuid(),
    type: MessageType.MESSAGE,
    text: message,
    error: true,
    retryContext,
    sent: false,
  };
}

// A short note of the chat, shown dimmed between the messages.
export function getNoticeMessage(message: string): MessageObject {
  return {
    messageId: generateUuid(),
    type: MessageType.MESSAGE,
    text: message,
    notice: true,
    sent: false,
  };
}

export function getExplainMessage(message: string): MessageObject {
  return {
    messageId: generateUuid(),
    type: MessageType.EXPLAIN,
    text: message,
    sent: true,
  };
}

export function getToolMessage(toolCall: ToolCallView): MessageObject {
  return {
    messageId: generateUuid(),
    type: MessageType.TOOL,
    text: "",
    toolCall,
    sent: false,
  };
}

export function getInterruptMessage(request: ApprovalRequest): MessageObject {
  return {
    messageId: generateUuid(),
    type: MessageType.INTERRUPT,
    text: "",
    action: request.actionTitle,
    actionDetails: request.proposedYaml,
    resources: request.currentYaml,
    diff: request.diff,
    hidesSecret: request.hidesSecret,
    approved: null,
    approvalId: request.approvalId,
    sent: false,
  };
}
