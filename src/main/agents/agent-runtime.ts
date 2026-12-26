// The agents of every cluster, as the bridge serves them. One runtime lives from
// `onActivate` to `onDeactivate`; a reload builds a new one.
//
// An agent is built for every run, for the run's cluster and the model of the
// preferences, so a change of the preferences applies to the next run. What
// lasts between runs is the conversation, stored per cluster, agent and
// conversation in `AgentStateStore`, and the MCP servers of each cluster.

import { disposeKubeClient, type ExtensionInfo, getKubeClient, ProcessRegistry } from "@freelensapp/agent-tools";
import { Main } from "@freelensapp/extensions";
import { wrapLanguageModel } from "ai";
import { compareStructural, reaction } from "mobx";
import { checkpointNamespace } from "../../common/agent/checkpoint-namespace";
import { BridgeErrorCode } from "../../common/bridge/protocol";
import { providerBaseUrl } from "../../common/provider/ai-models";
import { approximateTokenCount } from "../../common/provider/token-estimate";
import { AgentStateStore, PreferencesStore } from "../../common/store";
import { BridgeRequestError } from "../bridge/bridge-error";
import { McpClients } from "../mcp/mcp-clients";
import { agentInstructions } from "../provider/agent-rules-provider";
import useLog from "../utils/logger";
import { pendingApprovalEvent, runAgent } from "./agent-service";
import { type AgentKind, buildFreelensAgent, buildMcpAgent, type ChatAgent } from "./agents";
import { useAiAnalysisService } from "./ai-analysis-service";
import { contextFitMiddleware, fitToContext } from "./context-fit";
import { conversationUsage, toolDefinitionTokens } from "./context-usage";
import {
  approximateConversationTokens,
  closeUnfinishedCalls,
  resumeConversation,
  summaryMessage,
  toHistoryMessages,
  trimHistory,
} from "./conversation";
import { describeAgentError } from "./describe-error";
import { useSessionCompactionService } from "./session-compaction-service";
import { buildKubernetesTools, kubernetesToolDescriptions } from "./tools/kubernetes-tools";

import type { LanguageModel, ModelMessage } from "ai";

import type {
  AgentRunRequest,
  CompactRequest,
  CompactResponse,
  ContextResponse,
  ConversationRequest,
  ExplainRequest,
  NamespaceView,
  ToolDescription,
} from "../../common/bridge/protocol";
import type { StoredAgentMessage } from "../../common/store/agent-state-store";

const cutNotice = (contextSize: number) =>
  `The results of the tools do not fit into the context of the model (${contextSize.toLocaleString("en-US")} tokens), so it got only a part of them. Ask for less, or load the model with a larger context.`;

export class AgentRuntime {
  private readonly log = useLog("AgentRuntime").log;
  private readonly preferencesStore = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  private readonly disposers: (() => void)[];
  // The kubectl and helm that the tools of all runs have started.
  private readonly processes = new ProcessRegistry();
  // The run of each cluster, "Explain" included. A run stores its conversation when it is stopped,
  // so whatever replaces the conversation next stops the run and waits for it.
  private readonly runs = new Map<string, { controller: AbortController; ended: Promise<void> }>();

  constructor(
    // What the agent tells about this extension when it is asked.
    private readonly extension: ExtensionInfo,
    // The model of the preferences, read for every request; a test passes a
    // mock model.
    private readonly getModel: () => Promise<LanguageModel>,
    private readonly mcpClients: McpClients = new McpClients(),
    // The context of the selected model, when it is known, read for every run. With
    // `load` a server may load the model to tell it.
    readonly getContextSize: (load?: { signal?: AbortSignal }) => Promise<number | undefined> = async () => undefined,
  ) {
    this.disposers = [
      // Turning MCP off or changing its configuration stops every server; the
      // next request starts the new configuration's servers once.
      reaction(
        () => [this.preferencesStore.mcpEnabled, this.preferencesStore.mcpConfiguration],
        () => void this.mcpClients.closeAll(),
        { equals: compareStructural },
      ),
      // A disconnect removes the files of the cluster's environment, so the
      // servers started with it stop; they start again on the next request.
      reaction(
        () => Main.Catalog.getAllClusters().map(({ id, status }) => `${id}=${status}`),
        () => void this.mcpClients.closeDisconnected(),
        { equals: compareStructural },
      ),
    ];
  }

  /** Stops the MCP servers, kubectl, helm and the reactions; called from `onDeactivate`. */
  async dispose(): Promise<void> {
    for (const dispose of this.disposers) {
      dispose();
    }
    this.processes.killAll();
    await this.mcpClients.closeAll();
  }

  private get store() {
    return AgentStateStore.getInstanceOrCreate<AgentStateStore>();
  }

  private get activeKind(): AgentKind {
    return this.preferencesStore.mcpEnabled ? "mcp" : "freelens";
  }

  private loadConversation(clusterId: string, kind: AgentKind, conversationId: string): ModelMessage[] {
    return this.store.getConversation(
      checkpointNamespace(clusterId, kind),
      conversationId,
    ) as unknown as ModelMessage[];
  }

  private saveConversation(clusterId: string, kind: AgentKind, conversationId: string, messages: ModelMessage[]) {
    this.store.setConversation(
      checkpointNamespace(clusterId, kind),
      conversationId,
      messages as unknown as StoredAgentMessage[],
    );
  }

  private async getFittedModel(onCut: (contextSize: number) => void): Promise<LanguageModel> {
    return wrapLanguageModel({
      model: (await this.getModel()) as Parameters<typeof wrapLanguageModel>[0]["model"],
      middleware: contextFitMiddleware({ getContextSize: this.getContextSize, onCut }),
    });
  }

  private async buildAgent(
    clusterId: string,
    kind: AgentKind,
    onCut: (contextSize: number) => void,
    namespaces?: NamespaceView,
  ): Promise<ChatAgent> {
    if (kind === "mcp") {
      // The tools call the servers that are running now; the servers keep
      // running for the next run of the cluster.
      const tools = await this.mcpClients.getTools(clusterId, this.preferencesStore.mcpConfiguration);
      return buildMcpAgent(await this.getFittedModel(onCut), tools);
    }
    const model = await this.getFittedModel(onCut);
    // The library caches a client per cluster id; a run starts with one of the
    // cluster as Freelens has it now.
    disposeKubeClient(clusterId);
    return buildFreelensAgent(model, {
      client: getKubeClient(clusterId),
      appContext: { extension: this.extension, namespaces },
      registry: this.processes,
    });
  }

  private describeError(error: unknown) {
    const { activeProvider } = this.preferencesStore;
    const baseUrl = activeProvider ? providerBaseUrl(this.preferencesStore, activeProvider) : "";
    return new Error(describeAgentError(error, baseUrl));
  }

  private async stopRun(clusterId: string) {
    const run = this.runs.get(clusterId);
    run?.controller.abort();
    await run?.ended;
  }

  run(request: AgentRunRequest, requestSignal: AbortSignal) {
    return this.asOnlyRun(request.clusterId, requestSignal, (signal) => this.runConversation(request, signal));
  }

  explain(request: ExplainRequest, requestSignal: AbortSignal) {
    return this.asOnlyRun(request.clusterId, requestSignal, (signal) => this.explainInConversation(request, signal));
  }

  private async *asOnlyRun<T>(
    clusterId: string,
    requestSignal: AbortSignal,
    start: (signal: AbortSignal) => AsyncGenerator<T>,
  ) {
    const controller = new AbortController();
    const ended = Promise.withResolvers<void>();
    const previous = this.stopRun(clusterId);
    const run = { controller, ended: ended.promise };
    this.runs.set(clusterId, run);
    try {
      await previous;
      yield* start(AbortSignal.any([requestSignal, controller.signal]));
    } finally {
      if (this.runs.get(clusterId) === run) {
        this.runs.delete(clusterId);
      }
      ended.resolve();
    }
  }

  private async *runConversation(
    { clusterId, conversationId, input, namespaces }: AgentRunRequest,
    signal: AbortSignal,
  ) {
    try {
      const kind = this.activeKind;
      const stored = this.loadConversation(clusterId, kind, conversationId);
      const save = (conversation: ModelMessage[]) =>
        this.saveConversation(clusterId, kind, conversationId, conversation);
      let messages: ModelMessage[];
      if (input.kind === "resume") {
        // A pending approval is read from the stored messages, so it survives a
        // restart. A clear removes them, and with them the approval.
        const resumed = resumeConversation(stored, input.approvalId, input.answer === "yes");
        if (!resumed) {
          throw new BridgeRequestError("There is no pending approval to answer.", BridgeErrorCode.noPendingApproval);
        }
        messages = resumed;
      } else {
        messages = trimHistory([...closeUnfinishedCalls(stored), { role: "user", content: input.text }]);
      }
      let cutTo: number | undefined;
      const onCut = (contextSize: number) => (cutTo = contextSize);
      const agent = await this.buildAgent(clusterId, kind, onCut, namespaces);
      if (input.kind === "resume") {
        // The calls of a step are asked about one by one, and run once the last
        // one is answered.
        const next = await pendingApprovalEvent(agent, messages);
        // Stored before the approved calls run, so that a retry of the answer
        // cannot run them again, whatever happens to the run.
        save(messages);
        if (next) {
          yield next;
          return;
        }
      }
      let told = false;
      for await (const event of runAgent({ agent, messages, signal, save })) {
        if (cutTo !== undefined && !told) {
          told = true;
          yield { type: "notice" as const, text: cutNotice(cutTo) };
        }
        yield event;
      }
    } catch (error) {
      if (signal.aborted) {
        this.log.info("The run was stopped", { clusterId, conversationId });
        throw error;
      }
      if (error instanceof BridgeRequestError) {
        this.log.warn(error.message, { clusterId, conversationId });
        throw error;
      }
      this.log.error("Error while running the agent: ", error);
      throw this.describeError(error);
    }
  }

  // The model gets the text alone, without the conversation. The explanation is a turn
  // of the conversation all the same, so that the next prompt can refer to it.
  private async *explainInConversation({ clusterId, conversationId, text }: ExplainRequest, signal: AbortSignal) {
    const kind = this.activeKind;
    let answer = "";
    const remember = (): number => {
      const stored = this.loadConversation(clusterId, kind, conversationId);
      const messages = trimHistory([...closeUnfinishedCalls(stored), { role: "user", content: text }]);
      messages.push({ role: "assistant", content: answer });
      this.saveConversation(clusterId, kind, conversationId, messages);
      return approximateConversationTokens(messages) - approximateConversationTokens(stored);
    };
    try {
      for await (const event of useAiAnalysisService(this.getModel).analyze(text, signal)) {
        if (event.type === "text") {
          answer += event.text;
        }
        yield event;
      }
      if (answer) {
        yield { type: "context" as const, addedTokens: remember() };
      }
    } catch (error) {
      if (signal.aborted) {
        if (answer) {
          remember();
        }
        this.log.info("The AI analysis was stopped");
        throw error;
      }
      this.log.error("Error in AI analysis: ", error);
      throw this.describeError(error);
    }
  }

  // Replaces the stored conversation with a summary of it.
  async compact(
    { clusterId, conversationId, dropOnFailure }: CompactRequest,
    signal: AbortSignal,
  ): Promise<CompactResponse> {
    const kind = this.activeKind;
    try {
      const messages = this.loadConversation(clusterId, kind, conversationId);
      const contextSize = await this.getContextSize({ signal });
      const { messages: fitted } = contextSize ? fitToContext(messages, contextSize) : { messages };
      const summary = await useSessionCompactionService(this.getModel).summarize(toHistoryMessages(fitted), signal);
      signal.throwIfAborted();
      const compacted = summary.length > 0 ? [summaryMessage(summary)] : [];
      this.saveConversation(clusterId, kind, conversationId, compacted);
      return { contextTokens: approximateConversationTokens(compacted) };
    } catch (error) {
      if (signal.aborted) {
        this.log.info("The compaction was stopped", { clusterId, conversationId });
        throw error;
      }
      this.log.error("Failed to compact session: ", error);
      if (!dropOnFailure) {
        throw this.describeError(error);
      }
      this.saveConversation(clusterId, kind, conversationId, []);
      return { contextTokens: 0 };
    }
  }

  // Wipes the conversations of both agents of the cluster, so a restart right
  // after a clear does not restore the model-side context. Other clusters'
  // memory is left untouched.
  async clear({ clusterId }: ConversationRequest): Promise<Record<string, never>> {
    await this.stopRun(clusterId);
    this.store.clearForCluster(clusterId);
    return {};
  }

  async tools(clusterId: string): Promise<ToolDescription[]> {
    if (this.preferencesStore.mcpEnabled) {
      const tools = await this.mcpClients.getTools(clusterId, this.preferencesStore.mcpConfiguration);
      return Object.entries(tools).map(([name, { description }]) => ({
        name,
        description: typeof description === "string" ? description : "",
      }));
    }
    return kubernetesToolDescriptions();
  }

  /** What fills the context of the model; it sends nothing to the model. */
  async context({ clusterId, conversationId }: ConversationRequest): Promise<ContextResponse> {
    const kind = this.activeKind;
    const mcp = kind === "mcp";
    const tools = mcp
      ? await this.mcpClients.getTools(clusterId, this.preferencesStore.mcpConfiguration)
      : buildKubernetesTools({
          client: getKubeClient(clusterId),
          appContext: { extension: this.extension },
          registry: this.processes,
        });
    return {
      // The MCP agent has no instructions.
      instructions: mcp ? 0 : approximateTokenCount(agentInstructions()),
      tools: await toolDefinitionTokens(tools),
      toolCount: Object.keys(tools).length,
      ...conversationUsage(this.loadConversation(clusterId, kind, conversationId)),
    };
  }
}
