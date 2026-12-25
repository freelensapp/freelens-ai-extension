import { MessageType } from "./message-type";

import type { ToolCallView, ToolResultView } from "../bridge/protocol";

// Describes how to re-run a query that failed, so an error message can offer a
// "Retry" button. Kept to plain serializable fields because message objects are
// persisted to localStorage as JSON.
//   - "message": a normal user prompt -> re-run the agent with the same text.
//   - "resume":  an approval answer ("yes"/"no") to a tool-use interrupt.
//   - "explain": an EXPLAIN request analyzed by the AI analysis service.
export interface RetryContext {
  kind: "message" | "resume" | "explain";
  text: string;
  // The approval a "resume" answers.
  approvalId?: string;
}

export interface ToolCall extends ToolCallView {
  result?: string;
  // Absent while the call runs or waits on an approval. A stopped one never told
  // how it ended.
  outcome?: ToolResultView["outcome"] | "stopped";
}

export interface MessageObject {
  messageId: string;
  type: MessageType;
  text: string;
  // The model's reasoning ("chain-of-thought"), streamed before the answer and
  // rendered in a separate collapsible block. Absent for messages without it.
  reasoning?: string;
  // The title of an approval request.
  action?: string;
  // The action as YAML. A transcript of an earlier version can have the request
  // as Markdown in `text` instead.
  actionDetails?: string;
  // The current full YAML of the resource the action changes, so that the change
  // can be undone.
  resources?: string;
  // From the current resource to the new one, shown in place of `actionDetails`.
  diff?: string;
  // The values of a Secret are masked in the above.
  hidesSecret?: boolean;
  // The user's decision, null while there is none.
  approved?: boolean | null;
  // Nobody was asked: the permission mode approved the action.
  automatic?: boolean;
  // Names the approval of an interrupt in the run that answers it.
  approvalId?: string;
  // The call of a message of the type TOOL.
  toolCall?: ToolCall;
  // Marks an agent error message that should render a "Retry" button. The
  // `retryContext` carries everything needed to re-run the failed query.
  error?: boolean;
  retryContext?: RetryContext;
  // Marks a note of the chat itself, such as a run stopped by the extension
  // stopping; the next answer starts a message of its own after it.
  notice?: boolean;
  sent: boolean;
}
