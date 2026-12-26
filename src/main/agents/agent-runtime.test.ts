import { ProcessRegistry } from "@freelensapp/agent-tools";
import { Common, Main } from "@freelensapp/extensions";
import { dynamicTool, jsonSchema, type ToolSet } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { observable, runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeKubeJsonApi, installFakeClusters } from "../../../test/kube-json-api";
import {
  endlessModel,
  finishPart,
  messageText,
  scriptedModel,
  textParts,
  toolCallPart,
} from "../../../test/mock-language-model";
import { AIProviders } from "../../common/provider/ai-models";
import { AgentStateStore, PreferencesStore } from "../../common/store";
import { McpClients } from "../mcp/mcp-clients";
import { AgentRuntime } from "./agent-runtime";

import type { LanguageModelV4Prompt } from "@ai-sdk/provider";
import type { LanguageModel, ModelMessage } from "ai";

import type { AgentRunRequest, ApprovalRequest } from "../../common/bridge/protocol";
import type { AgentStateModel } from "../../common/store/agent-state-store";

const collect = async (events: AsyncIterable<unknown>) => {
  const collected: unknown[] = [];
  for await (const event of events) {
    collected.push(event);
  }
  return collected;
};

const textOf = (events: unknown[]) =>
  (events as { type: string; text?: string }[]).map(({ text }) => text ?? "").join("");

const request = (clusterId: string, text = "hi", conversationId = "t1"): AgentRunRequest => ({
  clusterId,
  conversationId,
  input: { kind: "message", text },
});

const resume = (clusterId: string, answer: string, approvalId = "unknown"): AgentRunRequest => ({
  clusterId,
  conversationId: "t1",
  input: { kind: "resume", answer, approvalId },
});

// The approval that the run ended with.
const approvalOf = (events: unknown[]) =>
  (events as { type: string; value?: ApprovalRequest }[]).find(({ type }) => type === "interrupt")?.value;

// A model that answers with the last prompt and the tools it was offered, and
// asks for a namespace delete when the prompt says "delete".
const echoScript = (prompt: LanguageModelV4Prompt, { tools }: { tools?: { name: string }[] }) => {
  const last = prompt.at(-1);
  if (last?.role === "user" && messageText(last).includes("delete")) {
    return [
      toolCallPart("freelens_delete_resource", { apiVersion: "v1", kind: "Namespace", name: "old" }),
      finishPart("tool-calls"),
    ];
  }
  const toolNames = (tools ?? []).map(({ name }) => name).join(",");
  return [...textParts(`${last?.role}: ${messageText(last)} [${toolNames.slice(0, 40)}]`), finishPart("stop")];
};

const preferences = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();
const store = () => AgentStateStore.getInstanceOrCreate<AgentStateStore>();
const conversation = (namespace: string, conversationId = "t1") =>
  store().getConversation(namespace, conversationId) as unknown as ModelMessage[];

type ClusterInfo = ReturnType<typeof Main.Catalog.getAllClusters>[number];

// The part of a catalog cluster the runtime reads.
const cluster = (id: string, status: Common.Clusters.ClusterConnectionStatus) => ({ id, status }) as ClusterInfo;

// MCP clients whose tools are named after the cluster and the number of the
// start, and which record what the runtime stops.
const fakeMcpClients = () => {
  let starts = 0;
  const tools = new Map<string, ToolSet>();
  const mcpClients = new McpClients();
  vi.spyOn(mcpClients, "getTools").mockImplementation(async (clusterId: string) => {
    let current = tools.get(clusterId);
    if (!current) {
      starts += 1;
      current = {
        [`${clusterId}-tool-${starts}`]: dynamicTool({
          description: "an MCP tool",
          inputSchema: jsonSchema({ type: "object" }),
          execute: async () => "done",
        }),
      };
      tools.set(clusterId, current);
    }
    return current;
  });
  vi.spyOn(mcpClients, "closeAll").mockImplementation(async () => tools.clear());
  vi.spyOn(mcpClients, "closeDisconnected").mockResolvedValue();
  return { mcpClients, stop: (clusterId: string) => tools.delete(clusterId) };
};

let runtimes: AgentRuntime[] = [];

const createRuntime = (
  mcpClients?: McpClients,
  model: LanguageModel = scriptedModel(echoScript),
  contextSize?: number,
) => {
  const runtime = new AgentRuntime(
    { name: "ai", version: "1.0.0" },
    async () => model,
    mcpClients,
    async () => contextSize,
  );
  runtimes.push(runtime);
  return runtime;
};

beforeEach(() => {
  PreferencesStore.resetInstance();
  AgentStateStore.resetInstance();
  vi.mocked(Main.Catalog.getAllClusters).mockReset().mockReturnValue([]);
  installFakeClusters({
    "cluster-a": createFakeKubeJsonApi({ "/api/v1/namespaces/old": { metadata: { name: "old" } } }),
    "cluster-b": createFakeKubeJsonApi(),
  });
});

afterEach(async () => {
  for (const runtime of runtimes) {
    await runtime.dispose();
  }
  runtimes = [];
});

describe("AgentRuntime", () => {
  it("runs the agent on the request's cluster and keeps each cluster's conversation apart", async () => {
    const runtime = createRuntime();
    const signal = new AbortController().signal;

    expect(textOf(await collect(runtime.run(request("cluster-a", "first"), signal)))).toContain("user: first");
    expect(textOf(await collect(runtime.run(request("cluster-b", "other"), signal)))).toContain("user: other");
    expect(textOf(await collect(runtime.run(request("cluster-a", "second"), signal)))).toContain("user: second");

    expect(conversation("cluster-a::freelens").map(({ role }) => role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
    ]);
    expect(conversation("cluster-b::freelens")).toHaveLength(2);
  });

  it("turns an endpoint error into the message the chat shows", async () => {
    preferences().openAIBaseUrl = "http://litellm.local:4000";
    const failing = new MockLanguageModelV4({
      doStream: async () => {
        throw Object.assign(new Error("Internal error"), { statusCode: 502 });
      },
    });
    const runtime = createRuntime(undefined, failing);

    await expect(collect(runtime.run(request("cluster-a"), new AbortController().signal))).rejects.toThrow(
      "The AI endpoint http://litellm.local:4000 answered with a server error.",
    );
  });

  describe("with a result that does not fit into the context", () => {
    const stored = [
      { role: "user", content: "list the pods" },
      {
        role: "assistant",
        content: [{ type: "tool-call", toolCallId: "1", toolName: "freelens_resources", input: {} }],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "1",
            toolName: "freelens_resources",
            output: { type: "text", value: "x".repeat(66_000) },
          },
        ],
      },
    ];
    const signal = new AbortController().signal;

    beforeEach(() => store().setConversation("cluster-a::freelens", "t1", stored));

    it("cuts it for the model, tells the user once, and stores it whole", async () => {
      const model = scriptedModel(echoScript);

      const events = await collect(createRuntime(undefined, model, 16_384).run(request("cluster-a", "go on"), signal));

      expect(JSON.stringify(model.doStreamCalls[0].prompt)).toContain("[Cut here: ");
      expect(events.filter((event) => (event as { type: string }).type === "notice")).toEqual([
        { type: "notice", text: expect.stringContaining("the context of the model (16,384 tokens)") },
      ]);
      expect(conversation("cluster-a::freelens").slice(0, 3)).toEqual(stored);
    });

    it("ends the run with the reason when the tools alone fill the context", async () => {
      const model = scriptedModel(echoScript);

      await expect(
        collect(createRuntime(undefined, model, 4096).run(request("cluster-a", "go on"), signal)),
      ).rejects.toThrow("Load the model with a larger context");
      expect(model.doStreamCalls).toHaveLength(0);
    });
  });

  it("resumes a conversation that waits on an approval, from its stored messages", async () => {
    const runtime = createRuntime();
    const signal = new AbortController().signal;

    const first = await collect(runtime.run(request("cluster-a", "delete the namespace old"), signal));
    expect(first).toContainEqual(expect.objectContaining({ type: "interrupt" }));

    // A new runtime, as after a restart, reads the approval from the store.
    const restarted = createRuntime();
    const resumed = await collect(restarted.run(resume("cluster-a", "no", approvalOf(first)?.approvalId), signal));

    expect(textOf(resumed)).toContain("tool: denied: The user denied the action");
  });

  it("refuses a resume of a conversation with no pending approval, and runs nothing", async () => {
    const model = scriptedModel(echoScript);
    const runtime = createRuntime(undefined, model);

    const refused = collect(runtime.run(resume("cluster-a", "yes"), new AbortController().signal));

    await expect(refused).rejects.toThrow("There is no pending approval to answer.");
    await expect(refused).rejects.toMatchObject({ code: "no-pending-approval" });
    expect(model.doStreamCalls).toEqual([]);
  });

  it("denies a pending approval when a new prompt comes instead of an answer", async () => {
    const runtime = createRuntime();
    const signal = new AbortController().signal;
    await collect(runtime.run(request("cluster-a", "delete the namespace old"), signal));

    await collect(runtime.run(request("cluster-a", "never mind"), signal));

    const messages = conversation("cluster-a::freelens");
    expect(messages.map(({ role }) => role)).toEqual(["user", "assistant", "tool", "user", "assistant"]);
    expect(messages[2]?.content).toContainEqual(
      expect.objectContaining({ type: "tool-result", output: expect.objectContaining({ type: "execution-denied" }) }),
    );
  });

  describe("with two writes in one step", () => {
    const signal = new AbortController().signal;
    let api: ReturnType<typeof createFakeKubeJsonApi>;
    // Set to make the model fail once it was sent the results of the tools.
    let modelFails: boolean;

    const model = () => {
      const scripted = scriptedModel((prompt) =>
        prompt.at(-1)?.role === "tool"
          ? [...textParts("both handled"), finishPart("stop")]
          : [
              toolCallPart("freelens_delete_resource", { apiVersion: "v1", kind: "Namespace", name: "old" }, "call-1"),
              toolCallPart(
                "freelens_delete_resource",
                { apiVersion: "v1", kind: "Namespace", name: "older" },
                "call-2",
              ),
              finishPart("tool-calls"),
            ],
      );
      return new MockLanguageModelV4({
        doStream: async (options) => {
          if (modelFails && options.prompt.at(-1)?.role === "tool") {
            throw new Error("the endpoint is gone");
          }
          return scripted.doStream(options);
        },
      });
    };

    const deleted = () =>
      api
        .actions()
        .filter(({ method }) => method === "del")
        .map(({ path }) => path);

    beforeEach(() => {
      modelFails = false;
      api = createFakeKubeJsonApi({
        "/api/v1/namespaces/old": { metadata: { name: "old" } },
        "/api/v1/namespaces/older": { metadata: { name: "older" } },
      });
      installFakeClusters({ "cluster-a": api });
    });

    it("asks about each one, and applies only the approved one", async () => {
      const runtime = createRuntime(undefined, model());

      const one = approvalOf(await collect(runtime.run(request("cluster-a"), signal)));
      expect(one?.actionTitle).toContain("(1 of 2)");
      const second = await collect(runtime.run(resume("cluster-a", "yes", one?.approvalId), signal));
      const two = approvalOf(second);
      expect(two?.actionTitle).toContain("(2 of 2)");
      expect(two?.approvalId).not.toBe(one?.approvalId);
      expect(deleted()).toEqual([]);

      const last = await collect(runtime.run(resume("cluster-a", "no", two?.approvalId), signal));

      expect(textOf(last)).toContain("both handled");
      expect(deleted()).toEqual(["/api/v1/namespaces/old"]);
    });

    it("asks about the second one again when the first answer is repeated", async () => {
      const runtime = createRuntime(undefined, model());
      const one = approvalOf(await collect(runtime.run(request("cluster-a"), signal)));
      const two = approvalOf(await collect(runtime.run(resume("cluster-a", "yes", one?.approvalId), signal)));

      const repeated = await collect(runtime.run(resume("cluster-a", "yes", one?.approvalId), signal));

      expect(approvalOf(repeated)?.approvalId).toBe(two?.approvalId);
      expect(deleted()).toEqual([]);
    });

    it("keeps the applied writes when the model fails after them, and a retry does not run them again", async () => {
      const runtime = createRuntime(undefined, model());
      const one = approvalOf(await collect(runtime.run(request("cluster-a"), signal)));
      const two = approvalOf(await collect(runtime.run(resume("cluster-a", "yes", one?.approvalId), signal)));
      modelFails = true;
      await expect(collect(runtime.run(resume("cluster-a", "yes", two?.approvalId), signal))).rejects.toThrow();
      const applied = ["/api/v1/namespaces/old", "/api/v1/namespaces/older"];
      expect(deleted().toSorted()).toEqual(applied);

      modelFails = false;
      const retried = await collect(runtime.run(resume("cluster-a", "yes", two?.approvalId), signal));

      expect(textOf(retried)).toContain("both handled");
      expect(deleted().toSorted()).toEqual(applied);
    });
  });

  it("keeps the last five turns of the conversation", async () => {
    const runtime = createRuntime();
    const signal = new AbortController().signal;
    for (const turn of [1, 2, 3, 4, 5, 6, 7]) {
      await collect(runtime.run(request("cluster-a", `turn ${turn}`), signal));
    }

    const prompts = conversation("cluster-a::freelens").filter(({ role }) => role === "user");
    expect(prompts.map(({ content }) => content)).toEqual(["turn 3", "turn 4", "turn 5", "turn 6", "turn 7"]);
  });

  it("clears the stored memory of the cluster only", async () => {
    store().setConversation("cluster-a::freelens", "t1", [{ role: "user", content: "a" }]);
    store().setConversation("cluster-a::mcp", "t1", [{ role: "user", content: "a" }]);
    store().setConversation("cluster-b::freelens", "t1", [{ role: "user", content: "b" }]);
    const runtime = createRuntime();

    expect(await runtime.clear({ clusterId: "cluster-a", conversationId: "t1" })).toEqual({});

    expect(store().conversations).toEqual({ "cluster-b::freelens": { t1: [{ role: "user", content: "b" }] } });
  });

  it("drops the LangGraph checkpoints of an earlier version without an error", () => {
    store().fromStore({ checkpoints: { "cluster-a::freelens": "serialized" } } as unknown as AgentStateModel);

    expect(store().conversations).toEqual({});
    expect(store().toJSON()).toEqual({ conversations: {} });
  });

  describe("compact", () => {
    const LISTED = [{ role: "user", content: "list the pods" }];
    const compactRequest = { clusterId: "cluster-a", conversationId: "t1", dropOnFailure: false };
    const summaryModel = () =>
      new MockLanguageModelV4({
        doGenerate: {
          content: [{ type: "text", text: " three pods " }],
          finishReason: { unified: "stop", raw: undefined },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: undefined },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
          warnings: [],
        },
      });
    const failingModel = () =>
      new MockLanguageModelV4({
        doGenerate: async () => {
          throw new Error("no answer");
        },
      });
    const signal = () => new AbortController().signal;

    beforeEach(() => store().setConversation("cluster-a::freelens", "t1", LISTED));

    it("replaces the conversation with its summary", async () => {
      const compacted = await createRuntime(undefined, summaryModel()).compact(compactRequest, signal());

      expect(compacted.contextTokens).toBeGreaterThan(0);
      expect(conversation("cluster-a::freelens")).toEqual([
        { role: "user", content: "Summary of the earlier (compacted) conversation:\nthree pods" },
      ]);
    });

    it("summarizes a conversation that is larger than the context", async () => {
      const model = summaryModel();
      const large = {
        type: "tool-result",
        toolCallId: "1",
        toolName: "a",
        output: { type: "text", value: "x".repeat(66_000) },
      };
      store().setConversation("cluster-a::freelens", "t1", [...LISTED, { role: "tool", content: [large] }]);

      await createRuntime(undefined, model, 16_384).compact(compactRequest, signal());

      expect(JSON.stringify(model.doGenerateCalls[0].prompt).length).toBeLessThan(40_000);
    });

    it("keeps the conversation when it fails, unless the next prompt would not fit", async () => {
      const runtime = createRuntime(undefined, failingModel());

      await expect(runtime.compact(compactRequest, signal())).rejects.toThrow();
      expect(conversation("cluster-a::freelens")).toEqual(LISTED);

      expect(await runtime.compact({ ...compactRequest, dropOnFailure: true }, signal())).toEqual({ contextTokens: 0 });
      expect(conversation("cluster-a::freelens")).toEqual([]);
    });

    it("keeps the conversation when it is stopped", async () => {
      const runtime = createRuntime(undefined, summaryModel());

      await expect(runtime.compact({ ...compactRequest, dropOnFailure: true }, AbortSignal.abort())).rejects.toThrow();

      expect(conversation("cluster-a::freelens")).toEqual(LISTED);
    });
  });

  describe("explain", () => {
    const explain = (runtime: AgentRuntime, signal = new AbortController().signal) =>
      runtime.explain({ clusterId: "cluster-a", conversationId: "t1", text: "BackOff" }, signal);

    beforeEach(() => {
      preferences().models = [{ provider: AIProviders.OPEN_AI, name: "gpt-5.5" }];
      preferences().savedKeys = [AIProviders.OPEN_AI];
    });

    it("keeps the explanation, without its prompt, for the next prompt", async () => {
      const prompts: string[] = [];
      const runtime = createRuntime(
        undefined,
        scriptedModel((prompt) => {
          prompts.push(prompt.map(messageText).join("|"));
          return [...textParts(prompts.length === 1 ? "The image is missing." : "Fixed."), finishPart("stop")];
        }),
      );

      const events = await collect(explain(runtime));
      await collect(runtime.run(request("cluster-a", "Fix it"), new AbortController().signal));

      expect(events).toContainEqual({ type: "context", addedTokens: 8 });
      expect(events).toContainEqual(expect.objectContaining({ type: "usage" }));
      expect(prompts[1]).toContain("BackOff|The image is missing.|Fix it");
      expect(conversation("cluster-a::freelens").slice(0, 2)).toEqual([
        { role: "user", content: "BackOff" },
        { role: "assistant", content: "The image is missing." },
      ]);
    });

    it("keeps nothing of an explanation that fails", async () => {
      const failing = new MockLanguageModelV4({
        doStream: async () => {
          throw new Error("down");
        },
      });

      await expect(collect(explain(createRuntime(undefined, failing)))).rejects.toThrow("down");

      expect(store().conversations).toEqual({});
    });

    it("keeps the explanation so far when it is stopped", async () => {
      const controller = new AbortController();
      const events = explain(
        createRuntime(
          undefined,
          endlessModel(() => undefined),
        ),
        controller.signal,
      );
      await events.next();
      const ended = collect(events).catch((error: unknown) => error);

      controller.abort();
      await ended;

      expect(conversation("cluster-a::freelens")).toEqual([
        { role: "user", content: "BackOff" },
        { role: "assistant", content: "It starts" },
      ]);
    });
  });

  describe("with a run in progress", () => {
    // Runs until the answer has started, which then goes on until the run is stopped.
    const startRun = async (runtime: AgentRuntime, signal = new AbortController().signal) => {
      const events = runtime.run(request("cluster-a", "endless"), signal);
      for (;;) {
        const { value } = await events.next();
        if ((value as { type: string } | undefined)?.type === "text") break;
      }
      return { ended: collect(events).catch((error: unknown) => error) };
    };
    const model = () =>
      endlessModel((prompt) => (messageText(prompt.at(-1)).includes("endless") ? undefined : textParts("answered")));
    const STOPPED = [
      { role: "user", content: "endless" },
      { role: "assistant", content: "It starts" },
    ];

    it("keeps the prompt and the answer so far when it is stopped", async () => {
      const controller = new AbortController();
      const { ended } = await startRun(createRuntime(undefined, model()), controller.signal);

      controller.abort();
      await ended;

      expect(conversation("cluster-a::freelens")).toEqual(STOPPED);
    });

    it("stops it for a new prompt, which sees what it left", async () => {
      const runtime = createRuntime(undefined, model());
      await startRun(runtime);

      await collect(runtime.run(request("cluster-a", "next"), new AbortController().signal));

      expect(conversation("cluster-a::freelens").slice(0, 3)).toEqual([...STOPPED, { role: "user", content: "next" }]);
    });

    it("stops it for a clear, and leaves nothing of it", async () => {
      const runtime = createRuntime(undefined, model());
      const { ended } = await startRun(runtime);

      await runtime.clear({ clusterId: "cluster-a", conversationId: "t1" });
      await ended;

      expect(store().conversations).toEqual({});
    });
  });

  it("ends the kubectl and helm that still run on dispose", async () => {
    const killAll = vi.spyOn(ProcessRegistry.prototype, "killAll");

    await createRuntime().dispose();

    expect(killAll).toHaveBeenCalledOnce();
    killAll.mockRestore();
  });

  it("refuses a run for a cluster that Freelens does not have", async () => {
    const model = scriptedModel(echoScript);

    await expect(
      collect(createRuntime(undefined, model).run(request("cluster-x"), new AbortController().signal)),
    ).rejects.toThrow('Cluster "cluster-x" is not registered in Freelens.');
    expect(model.doStreamCalls).toEqual([]);
  });

  it("lists the Kubernetes tools when MCP is off", async () => {
    const tools = await createRuntime().tools("cluster-a");

    expect(tools).toHaveLength(14);
    expect(tools).toContainEqual({
      name: "freelens_resources",
      description: expect.stringContaining("List or get Kubernetes resources"),
    });
  });
});

describe("AgentRuntime with MCP", () => {
  beforeEach(() => {
    preferences().mcpEnabled = true;
  });

  it("tells what fills the context of the agent that is active, without calling the model", async () => {
    const { mcpClients } = fakeMcpClients();
    preferences().mcpEnabled = false;
    const runtime = createRuntime(mcpClients);
    await collect(runtime.run(request("cluster-a", "first"), new AbortController().signal));

    const freelens = await runtime.context({ clusterId: "cluster-a", conversationId: "t1" });
    expect(freelens.toolCount).toBe((await runtime.tools("cluster-a")).length);
    expect(freelens.instructions).toBeGreaterThan(100);
    expect(freelens.tools).toBeGreaterThan(100);
    expect(freelens).toMatchObject({ prompts: 2, turns: 1 });
    expect(await runtime.context({ clusterId: "cluster-b", conversationId: "t1" })).toMatchObject({ turns: 0 });

    preferences().mcpEnabled = true;
    expect(await runtime.context({ clusterId: "cluster-a", conversationId: "t1" })).toMatchObject({
      instructions: 0,
      toolCount: 1,
      turns: 0,
    });
  });

  it("runs the MCP agent of the cluster with the tools of the cluster's servers", async () => {
    const { mcpClients } = fakeMcpClients();
    const runtime = createRuntime(mcpClients);
    const signal = new AbortController().signal;

    expect(textOf(await collect(runtime.run(request("cluster-a"), signal)))).toContain("[cluster-a-tool-1]");
    expect(textOf(await collect(runtime.run(request("cluster-b"), signal)))).toContain("[cluster-b-tool-2]");
    expect(await runtime.tools("cluster-a")).toEqual([{ name: "cluster-a-tool-1", description: "an MCP tool" }]);
    expect(mcpClients.getTools).toHaveBeenCalledWith("cluster-a", preferences().mcpConfiguration);
    // The MCP agent keeps a conversation of its own.
    expect(conversation("cluster-a::mcp")).toHaveLength(2);
    expect(conversation("cluster-a::freelens")).toEqual([]);
  });

  it("runs with the tools of the servers that run now, after they were started again", async () => {
    const { mcpClients, stop } = fakeMcpClients();
    const runtime = createRuntime(mcpClients);
    const signal = new AbortController().signal;
    await collect(runtime.run(request("cluster-a"), signal));

    stop("cluster-a");

    expect(textOf(await collect(runtime.run(request("cluster-a"), signal)))).toContain("[cluster-a-tool-2]");
  });

  it("stops every server when MCP is turned off or its configuration changes", async () => {
    const { mcpClients } = fakeMcpClients();
    createRuntime(mcpClients);

    runInAction(() => {
      preferences().mcpConfiguration = JSON.stringify({ mcpServers: { other: { command: "other" } } });
    });
    expect(mcpClients.closeAll).toHaveBeenCalledTimes(1);

    runInAction(() => {
      preferences().mcpEnabled = false;
    });
    expect(mcpClients.closeAll).toHaveBeenCalledTimes(2);
  });

  it("stops the servers of a cluster when its connection status changes", async () => {
    const clusters = observable.array([cluster("cluster-a", Common.Clusters.ClusterConnectionStatus.CONNECTED)]);
    vi.mocked(Main.Catalog.getAllClusters).mockImplementation(() => clusters.slice());
    const { mcpClients } = fakeMcpClients();
    createRuntime(mcpClients);

    runInAction(() => {
      clusters[0] = cluster("cluster-a", Common.Clusters.ClusterConnectionStatus.DISCONNECTED);
    });

    expect(mcpClients.closeDisconnected).toHaveBeenCalledOnce();
  });

  it("stops every server and follows no change after dispose", async () => {
    const { mcpClients } = fakeMcpClients();
    const runtime = createRuntime(mcpClients);

    await runtime.dispose();
    runInAction(() => {
      preferences().mcpEnabled = false;
    });

    expect(mcpClients.closeAll).toHaveBeenCalledOnce();
  });
});
