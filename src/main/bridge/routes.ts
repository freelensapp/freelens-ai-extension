import { BridgeRoute } from "../../common/bridge/protocol";

import type {
  AgentRunInput,
  AgentRunRequest,
  CompactRequest,
  ContextResponse,
  ContextSizeResponse,
  ConversationRequest,
  ExplainRequest,
  ModelPricingResponse,
  NamespaceView,
  ToolsResponse,
} from "../../common/bridge/protocol";
import type { AgentRuntime } from "../agents/agent-runtime";
import type { BridgeRoutes } from "./server";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const requireString = (body: Record<string, unknown>, key: string): string => {
  const value = body[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`The request has no "${key}".`);
  }
  return value;
};

const requireRecord = (body: unknown): Record<string, unknown> => {
  if (!isRecord(body)) {
    throw new Error("The request has no JSON body.");
  }
  return body;
};

export const parseConversationRequest = (body: unknown): ConversationRequest => {
  const record = requireRecord(body);
  return { clusterId: requireString(record, "clusterId"), conversationId: requireString(record, "conversationId") };
};

export const parseCompactRequest = (body: unknown): CompactRequest => {
  const record = requireRecord(body);
  return { ...parseConversationRequest(record), dropOnFailure: record.dropOnFailure === true };
};

const parseRunInput = (input: unknown): AgentRunInput => {
  const record = requireRecord(input);
  if (record.kind === "resume") {
    return {
      kind: "resume",
      answer: requireString(record, "answer"),
      approvalId: requireString(record, "approvalId"),
    };
  }
  if (record.kind === "message") {
    return { kind: "message", text: requireString(record, "text") };
  }
  throw new Error("The run input has an unknown kind.");
};

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

// The filter only informs the agent, so a run without a readable one goes on.
const parseNamespaces = (value: unknown): NamespaceView | undefined =>
  isRecord(value) && isStringArray(value.listed) && isStringArray(value.selected)
    ? { listed: value.listed, selected: value.selected }
    : undefined;

export const parseAgentRunRequest = (body: unknown): AgentRunRequest => {
  const record = requireRecord(body);
  const namespaces = parseNamespaces(record.namespaces);
  return {
    ...parseConversationRequest(record),
    input: parseRunInput(record.input),
    ...(namespaces ? { namespaces } : {}),
  };
};

export const parseExplainRequest = (body: unknown): ExplainRequest => {
  const record = requireRecord(body);
  return { clusterId: requireString(record, "clusterId"), text: requireString(record, "text") };
};

const requireQuery = (query: URLSearchParams, key: string): string => {
  const value = query.get(key);
  if (!value) {
    throw new Error(`The request has no "${key}".`);
  }
  return value;
};

// The cluster whose tools are listed: the MCP servers run per cluster.
export const parseToolsQuery = (query: URLSearchParams): string => requireQuery(query, "clusterId");

export const parseContextQuery = (query: URLSearchParams): ConversationRequest => ({
  clusterId: requireQuery(query, "clusterId"),
  conversationId: requireQuery(query, "conversationId"),
});

export const createBridgeRoutes = ({
  runtime,
  fetchModelPricing,
}: {
  runtime: AgentRuntime;
  fetchModelPricing: () => Promise<ModelPricingResponse>;
}): BridgeRoutes => ({
  [BridgeRoute.run]: {
    method: "POST",
    kind: "stream",
    handle: ({ body, signal }) => runtime.run(parseAgentRunRequest(body), signal),
  },
  [BridgeRoute.explain]: {
    method: "POST",
    kind: "stream",
    handle: ({ body, signal }) => runtime.explain(parseExplainRequest(body), signal),
  },
  [BridgeRoute.compact]: {
    method: "POST",
    kind: "json",
    handle: ({ body, signal }) => runtime.compact(parseCompactRequest(body), signal),
  },
  [BridgeRoute.clear]: {
    method: "POST",
    kind: "json",
    handle: ({ body }) => runtime.clear(parseConversationRequest(body)),
  },
  [BridgeRoute.tools]: {
    method: "GET",
    kind: "json",
    handle: async ({ query }): Promise<ToolsResponse> => ({ tools: await runtime.tools(parseToolsQuery(query)) }),
  },
  [BridgeRoute.context]: {
    method: "GET",
    kind: "json",
    handle: ({ query }): Promise<ContextResponse> => runtime.context(parseContextQuery(query)),
  },
  [BridgeRoute.modelPricing]: {
    method: "GET",
    kind: "json",
    handle: () => fetchModelPricing(),
  },
  [BridgeRoute.contextSize]: {
    method: "GET",
    kind: "json",
    handle: async (): Promise<ContextSizeResponse> => ({ contextSize: await runtime.getContextSize() }),
  },
});
