// The protocol of the local HTTP bridge between the renderer and the agents in
// main. Main serves it on 127.0.0.1 (src/main/bridge/server.ts) and writes the
// port and a per-launch token into PreferencesStore; the renderer reads both
// for every request (src/renderer/business/bridge/bridge-client.ts), so a
// reload of the extension, which starts a new bridge, needs no page reload.
//
// Every body is plain JSON. A run is the response to the request that started
// it: an SSE stream of the events below, ended by `done` or `error`, or by
// `cancelled` when the bridge closes first. Closing the request cancels the run.

import type { PermissionMode } from "../agent/permission-mode";
import type { ModelPricingMap } from "../provider/model-pricing";
import type { TokenUsage } from "../service/token-usage";

export const BRIDGE_HOST = "127.0.0.1";

// Carries the per-launch token. A request without it is refused with 401, so
// another local process that learns the port cannot use the user's API key.
export const BRIDGE_TOKEN_HEADER = "x-freelens-ai-token";

export const BridgeRoute = {
  // POST AgentRunRequest -> SSE of AgentRunEvent
  run: "/agent/run",
  // POST ExplainRequest -> SSE of ExplainEvent
  explain: "/agent/explain",
  // POST CompactRequest -> CompactResponse
  compact: "/agent/compact",
  // POST ConversationRequest -> {}
  clear: "/agent/clear",
  // GET ?clusterId= -> ToolsResponse
  tools: "/agent/tools",
  // GET ?clusterId=&conversationId= -> ContextResponse
  context: "/agent/context",
  // GET -> ModelPricingMap
  modelPricing: "/model/pricing",
  // GET -> ContextSizeResponse
  contextSize: "/model/context-size",
} as const;

export type BridgeRoutePath = (typeof BridgeRoute)[keyof typeof BridgeRoute];

// The chat's cluster and conversation; every agent request names both, so two
// cluster frames never share a run or a memory.
export interface ConversationRequest {
  clusterId: string;
  conversationId: string;
}

export type AgentRunInput =
  // A prompt typed by the user.
  | { kind: "message"; text: string }
  // The answer picked for a pending approval ("yes" or "no"), and which one it
  // answers: a repeated answer never reaches the approval that came after it.
  | { kind: "resume"; answer: string; approvalId: string };

// The namespace filter of the cluster frame, which only the renderer knows.
export interface NamespaceView {
  // The namespaces the filter offers.
  listed: string[];
  // The selected ones; empty when all are.
  selected: string[];
}

export interface AgentRunRequest extends ConversationRequest {
  input: AgentRunInput;
  // What the user means by "the selected namespaces".
  namespaces?: NamespaceView;
}

export interface ExplainRequest extends ConversationRequest {
  text: string;
}

export interface CompactRequest extends ConversationRequest {
  // What a failure does. When the next prompt would not fit, the conversation is
  // dropped, so that the prompt fits; when the user asked for the compaction, it
  // is kept and the request fails.
  dropOnFailure: boolean;
}

export interface CompactResponse {
  // The size of the compacted context, which replaces the last reading.
  contextTokens: number;
}

export interface ToolDescription {
  name: string;
  description: string;
}

export interface ToolsResponse {
  tools: ToolDescription[];
}

export interface ToolResultSize {
  toolName: string;
  // What the call was about, as in `ToolCallView`.
  summary: string;
  tokens: number;
}

// What the next request sends to the model, in approximate tokens.
export interface ContextResponse {
  // Sent with every request: the instructions of the agent, and the definitions of
  // its tools.
  instructions: number;
  tools: number;
  toolCount: number;
  // The stored conversation. `summary` is what a compaction left of the earlier one.
  summary: number;
  prompts: number;
  answers: number;
  toolCalls: number;
  toolResults: number;
  // The turns of the user in it, and the most that a new prompt keeps.
  turns: number;
  maxTurns: number;
  // The largest first.
  largestResults: ToolResultSize[];
}

export type ModelPricingResponse = ModelPricingMap;

// The context of the selected model, when the user set it or its server tells it.
export interface ContextSizeResponse {
  contextSize?: number;
}

// What an approval interrupt carries; the renderer renders it and answers with
// a `resume` run.
export interface ApprovalRequest {
  // Names the approval in the `resume` run that answers it.
  approvalId: string;
  // What the call does, such as "UPDATE SERVICE"; it tells the place among the
  // approvals of one step when there are several.
  actionTitle: string;
  // The action as YAML, or the command line of kubectl and helm.
  proposedYaml: string;
  // The current YAML of the resource the action changes, shown as a backup.
  currentYaml?: string;
  // From the current resource to the proposed one, when the action replaces it.
  diff?: string;
  // The action has to do with a Secret, whose values are masked in all of the
  // above.
  hidesSecret?: true;
  // The permission modes that approve the action without asking the user. The
  // renderer knows the mode of the chat, which can change during a run.
  automaticModes: PermissionMode[];
}

// A tool call of the agent, as the transcript shows it.
export interface ToolCallView {
  callId: string;
  toolName: string;
  // What the call is about, in one line: a resource, or a command line.
  summary: string;
  // As YAML, with a mask for the values of Secrets.
  input: string;
}

export interface ToolResultView {
  callId: string;
  // Only the start of a long one, and no value of a Secret that the call read.
  result: string;
  outcome: "success" | "error" | "denied";
}

// Marks an error the renderer acts on, rather than only shows.
export const BridgeErrorCode = {
  // A `resume` run for a conversation with no pending approval.
  noPendingApproval: "no-pending-approval",
} as const;

export type BridgeErrorCode = (typeof BridgeErrorCode)[keyof typeof BridgeErrorCode];

export interface BridgeError {
  message: string;
  code?: BridgeErrorCode;
}

// The last event of a stream that the bridge closed before it ended, because
// the extension stopped or reloaded in main. It comes in place of `done`: the
// work behind the stream is cancelled, and the connection closes after it.
export interface BridgeCancelledEvent {
  type: "cancelled";
}

export type AgentRunEvent =
  // Answer text, in the order it is generated.
  | { type: "text"; text: string }
  // The model's reasoning, shown apart from the answer.
  | { type: "reasoning"; reasoning: string }
  // Token usage to add onto the session counter; negative on a retry.
  | { type: "usage"; tokenUsage: TokenUsage }
  // The size of the persisted conversation the next prompt re-sends, and the
  // largest single call of the run.
  | { type: "context"; contextTokens: number; peakInputTokens: number }
  // A tool call the model made; it may still wait on an approval.
  | { type: "tool-call"; call: ToolCallView }
  // How a call ended, in the run that made it or in the one that answered its
  // approval.
  | { type: "tool-result"; result: ToolResultView }
  // A note about the run for the user, which is no part of the answer.
  | { type: "notice"; text: string }
  // A pending approval; the run ends after it.
  | { type: "interrupt"; value: ApprovalRequest }
  | { type: "error"; error: BridgeError }
  | { type: "done" }
  | BridgeCancelledEvent;

export type ExplainEvent =
  | { type: "text"; text: string }
  | { type: "usage"; tokenUsage: TokenUsage }
  // How much larger the conversation of the agent is with the explanation.
  | { type: "context"; addedTokens: number }
  | { type: "error"; error: BridgeError }
  | { type: "done" }
  | BridgeCancelledEvent;
