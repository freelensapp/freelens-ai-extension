// The Kubernetes tools of the agent: those of @freelensapp/agent-tools, as
// tools of the AI SDK. They are built for every run and bound to its cluster,
// never through module state: two cluster frames run at once.

import {
  type AppContext,
  createTools,
  isDestructiveCall,
  isEditCall,
  isKnownToolName,
  isMutatingToolName,
  isReadOnlyCliCall,
  isSensitiveRead,
  type KubeClient,
  type ProcessRegistry,
  TOOL_DESCRIPTIONS,
} from "@freelensapp/agent-tools";
import { type ToolSet, tool } from "ai";
import { z } from "zod";
import { PreferencesStore } from "../../../common/store";

import type { PermissionMode } from "../../../common/agent/permission-mode";
import type { ToolDescription } from "../../../common/bridge/protocol";

type ToolInput = Record<string, unknown>;

export interface KubernetesToolsOptions {
  client: KubeClient;
  appContext: AppContext;
  // Holds the running kubectl and helm, for the runtime to end them.
  registry: ProcessRegistry;
}

const preferences = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

/** The Kubernetes tools of a run, on the cluster of the client. */
export const buildKubernetesTools = ({ client, appContext, registry }: KubernetesToolsOptions): ToolSet =>
  Object.fromEntries(
    createTools({
      client,
      registry,
      appContext: () => appContext,
      podLogsTailLines: () => preferences().podLogsTailLines,
    }).map(({ name, description, schema, run }) => [
      name,
      tool({
        description,
        inputSchema: z.object(schema),
        // A rejection reaches the model as the error of the call.
        execute: (input, { toolCallId, abortSignal }) => run(input, { id: toolCallId, signal: abortSignal }),
      }),
    ]),
  );

// `kubectl logs` reads what the pod logs tool reads.
const readsPodLogs = (toolName: string, input: ToolInput) =>
  toolName === "freelens_pod_logs" ||
  (toolName === "freelens_kubectl" && Array.isArray(input.args) && input.args.includes("logs"));

/**
 * Whether the user approves a call before it runs: every one that can change
 * the cluster, and the reads of Secrets and of pod logs when the preferences
 * ask for it. The library runs a tool without asking, and a call it does not
 * recognize as a read is taken for a change.
 */
export const requiresApproval = (toolName: string, input: ToolInput): boolean => {
  const { secretsRequireApproval, podLogsRequireApproval } = preferences();
  // Before the other checks: a kubectl call that only reads can print a Secret.
  if (secretsRequireApproval && isSensitiveRead(toolName, input)) {
    return true;
  }
  if (podLogsRequireApproval && readsPodLogs(toolName, input)) {
    return true;
  }
  return !isKnownToolName(toolName) || (isMutatingToolName(toolName) && !isReadOnlyCliCall(toolName, input));
};

/**
 * The permission modes in which a call that `requiresApproval` runs without
 * asking the user. The values of Secrets go to the provider of the model and
 * stay in the conversation, so only `yolo` reads them unasked, and only `yolo`
 * runs a tool that the library does not know.
 */
export const automaticModes = (toolName: string, input: ToolInput): PermissionMode[] => {
  if (!isKnownToolName(toolName) || (preferences().secretsRequireApproval && isSensitiveRead(toolName, input))) {
    return ["yolo"];
  }
  if (!isMutatingToolName(toolName) || isReadOnlyCliCall(toolName, input)) {
    return ["acceptEdits", "auto", "yolo"];
  }
  return [
    ...(isEditCall(toolName) ? (["acceptEdits"] as const) : []),
    ...(isDestructiveCall(toolName, input) ? [] : (["auto"] as const)),
    "yolo",
  ];
};

/** The tools as "Show Tools" of the chat lists them. */
export const kubernetesToolDescriptions = (): ToolDescription[] =>
  Object.entries(TOOL_DESCRIPTIONS).map(([name, description]) => ({ name, description }));
