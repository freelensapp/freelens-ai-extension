import { Common, Main } from "@freelensapp/extensions";
import { generateText, isStepCount, tool } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AIProviders, PROVIDERS } from "../../common/provider/ai-models";
import { PreferencesStore } from "../../common/store";
import { useModelProvider } from "./model-provider";

const OPENAI_KEY_CREDENTIAL = PROVIDERS[AIProviders.OPEN_AI].credential;

const preferences = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

let credentials: Common.ExtensionCredentials;

const getModel = () => useModelProvider(credentials).getModel();

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

// A chat completion as an OpenAI-compatible endpoint answers it.
const completion = (content: string, model = "gpt-4.1") =>
  json({
    id: "chatcmpl-1",
    object: "chat.completion",
    created: 0,
    model,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
  });

// A response of the Responses API with the given output items.
const responsesAnswer = (output: Record<string, unknown>[]) =>
  json({
    id: "resp_1",
    object: "response",
    created_at: 0,
    model: "gpt-6.1-sol",
    status: "completed",
    output,
    usage: {
      input_tokens: 3,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: 1,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens: 4,
    },
  });

const requestsSent = () =>
  vi.mocked(Main.Util.fetch).mock.calls.map(([url, init]) => ({
    url: String(url),
    headers: new Headers(init?.headers as HeadersInit),
    body: JSON.parse(String(init?.body)),
  }));

const select = (name: string, baseUrl?: string) => {
  if (baseUrl) {
    preferences().openAIBaseUrl = baseUrl;
  }
  preferences().models = [{ provider: AIProviders.OPEN_AI, name }];
};

beforeEach(async () => {
  credentials = Common.Credentials.forExtension({} as Common.LensExtension);
  await credentials.set(OPENAI_KEY_CREDENTIAL, "preferences-key");
  PreferencesStore.resetInstance();
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.mocked(Main.Util.fetch).mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("useModelProvider().getModel", () => {
  it("throws without a selected model", async () => {
    await expect(getModel()).rejects.toThrow("No model selected.");
  });

  it("throws without a key", async () => {
    select("gpt-5.5");
    await credentials.delete(OPENAI_KEY_CREDENTIAL);

    await expect(getModel()).rejects.toThrow("No API key of OpenAI configured.");
  });

  it("sends the requests of another base URL through the host's fetch, to Chat Completions, with the key", async () => {
    vi.mocked(Main.Util.fetch).mockImplementation(async () => completion("pong") as never);
    select("gpt-4.1", "http://litellm.local:4000/v1");

    const { text } = await generateText({ model: await getModel(), prompt: "ping" });

    expect(text).toBe("pong");
    const [request] = requestsSent();
    expect(requestsSent()).toHaveLength(1);
    expect(request?.url).toBe("http://litellm.local:4000/v1/chat/completions");
    expect(request?.headers.get("authorization")).toBe("Bearer preferences-key");
    expect(request?.body).toMatchObject({ model: "gpt-4.1", temperature: 0 });
  });

  it("asks another base URL not to think, for LiteLLM and for Ollama", async () => {
    vi.mocked(Main.Util.fetch).mockImplementation(async () => completion("pong", "deepseek-v4") as never);
    select("deepseek-v4", "http://litellm.local:4000/v1");
    preferences().disableThinking = true;

    await generateText({ model: await getModel(), prompt: "ping" });

    expect(requestsSent()[0]?.body).toMatchObject({
      model: "deepseek-v4",
      thinking: { type: "disabled" },
      reasoning_effort: "none",
    });
  });

  it("sends Claude behind a gateway no temperature", async () => {
    vi.mocked(Main.Util.fetch).mockImplementation(async () => completion("pong", "claude-opus-5-6") as never);
    select("claude-opus-5-6", "http://litellm.local:4000/v1");

    await generateText({ model: await getModel(), prompt: "ping" });

    expect(requestsSent()[0]?.body).toEqual({
      model: "claude-opus-5-6",
      messages: [{ role: "user", content: "ping" }],
    });
  });

  it("recovers the DSML tool calls a DeepSeek model leaks into its text", async () => {
    vi.mocked(Main.Util.fetch)
      .mockImplementationOnce(
        async () =>
          completion(
            'Listing them.<｜｜DSML｜｜invoke name="freelens_cluster_version"></｜｜DSML｜｜invoke>',
            "deepseek-v4",
          ) as never,
      )
      .mockImplementationOnce(async () => completion("default, kube-system", "deepseek-v4") as never);
    select("deepseek-v4", "http://litellm.local:4000/v1");
    const execute = vi.fn(async () => ["default", "kube-system"]);

    const result = await generateText({
      model: await getModel(),
      prompt: "Which namespaces are there?",
      tools: { freelens_cluster_version: tool({ inputSchema: z.object({}), execute }) },
      stopWhen: isStepCount(2),
    });

    expect(execute).toHaveBeenCalledOnce();
    expect(result.steps[0]?.text).toBe("Listing them.");
    expect(result.steps[0]?.toolCalls).toMatchObject([{ toolName: "freelens_cluster_version", input: {} }]);
    expect(result.text).toBe("default, kube-system");
    // The second request carries the recovered call as a structured one.
    const replayed = requestsSent()[1]?.body.messages as Record<string, unknown>[];
    expect(replayed).toContainEqual(
      expect.objectContaining({
        role: "assistant",
        tool_calls: [expect.objectContaining({ function: { name: "freelens_cluster_version", arguments: "{}" } })],
      }),
    );
  });

  // On Chat Completions the AI SDK sends `none` for these models once there are tools.
  it.each([
    ["gpt-5.5", undefined, "high"],
    ["gpt-5.4-mini", undefined, "high"],
    // A name that the AI SDK does not know.
    ["openai/gpt-6.1-sol", "http://litellm.local:4000/v1", "high"],
    // The nearest effort that the model has.
    ["gpt-5.5", undefined, "max"],
  ])("sends the reasoning effort of %s with tools through the Responses API", async (name, baseUrl, effort) => {
    vi.mocked(Main.Util.fetch).mockImplementation(async () => responsesAnswer([]) as never);
    select(name, baseUrl);
    preferences().openAIReasoningEffort = effort;

    await generateText({
      model: await getModel(),
      prompt: "ping",
      tools: { freelens_cluster_version: tool({ inputSchema: z.object({}) }) },
    });

    const [request] = requestsSent();
    expect(request?.url).toBe(`${baseUrl ?? "https://api.openai.com/v1"}/responses`);
    expect(request?.body).toMatchObject({
      model: name,
      store: false,
      include: ["reasoning.encrypted_content"],
      reasoning: { effort: effort === "max" ? "xhigh" : effort },
    });
    expect(request?.body.temperature).toBeUndefined();
  });

  it("asks a model of the OpenAI API that does not reason for no reasoning", async () => {
    vi.mocked(Main.Util.fetch).mockImplementation(async () => responsesAnswer([]) as never);
    select("gpt-4.1");
    preferences().openAIReasoningEffort = "high";

    await generateText({ model: await getModel(), prompt: "ping" });

    const [request] = requestsSent();
    expect(request?.url).toBe("https://api.openai.com/v1/responses");
    expect(request?.body).toMatchObject({ model: "gpt-4.1", temperature: 0, store: false });
    expect(request?.body.include).toBeUndefined();
    expect(request?.body.reasoning).toBeUndefined();
  });

  it("runs the tool loop of a GPT-6 model through the Responses API without storing it", async () => {
    vi.mocked(Main.Util.fetch)
      .mockImplementationOnce(
        async () =>
          responsesAnswer([
            { type: "reasoning", id: "rs_1", summary: [], encrypted_content: "encrypted-reasoning" },
            {
              type: "function_call",
              id: "fc_1",
              call_id: "call_1",
              name: "freelens_cluster_version",
              arguments: "{}",
              status: "completed",
            },
          ]) as never,
      )
      .mockImplementationOnce(
        async () =>
          responsesAnswer([
            {
              type: "message",
              id: "msg_1",
              role: "assistant",
              status: "completed",
              content: [{ type: "output_text", text: "integration-tests", annotations: [] }],
            },
          ]) as never,
      );
    select("gpt-6.1-sol");
    preferences().openAIReasoningEffort = "medium";

    const result = await generateText({
      model: await getModel(),
      prompt: "Which namespaces are there?",
      tools: {
        freelens_cluster_version: tool({
          description: "List the namespaces",
          inputSchema: z.object({ labelSelector: z.string().optional() }),
          execute: async () => "integration-tests",
        }),
      },
      stopWhen: isStepCount(2),
    });
    expect(result.text).toBe("integration-tests");

    const requests = requestsSent();
    expect(requests.map(({ url }) => url)).toEqual([
      "https://api.openai.com/v1/responses",
      "https://api.openai.com/v1/responses",
    ]);
    for (const { body } of requests) {
      expect(body).toMatchObject({
        model: "gpt-6.1-sol",
        store: false,
        include: ["reasoning.encrypted_content"],
        reasoning: { effort: "medium" },
        tools: [{ type: "function", name: "freelens_cluster_version", strict: false }],
      });
      expect(body.temperature).toBeUndefined();
    }
    // The reasoning of the tool call goes back with its encrypted content, and
    // no item is referenced by an id that only a stored response would have.
    const replayed = requests[1]?.body.input as Record<string, unknown>[];
    expect(replayed).toContainEqual(
      expect.objectContaining({ type: "reasoning", encrypted_content: "encrypted-reasoning" }),
    );
    expect(replayed).toContainEqual(expect.objectContaining({ type: "function_call", call_id: "call_1" }));
    expect(replayed).toContainEqual(
      expect.objectContaining({ type: "function_call_output", call_id: "call_1", output: "integration-tests" }),
    );
    expect(replayed.some((item) => item.type === "item_reference")).toBe(false);
  });
});

const version = (execute = async () => "v1.38.0") => ({
  freelens_cluster_version: tool({ inputSchema: z.object({}), execute }),
});

describe("the models of Anthropic", () => {
  const message = (content: Record<string, unknown>[], stopReason = "end_turn") =>
    json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-fable-5-2",
      content,
      stop_reason: stopReason,
      usage: { input_tokens: 3, cache_read_input_tokens: 20, cache_creation_input_tokens: 10, output_tokens: 1 },
    });

  const selectClaude = async (name: string) => {
    await credentials.set(PROVIDERS[AIProviders.ANTHROPIC].credential, "anthropic-key");
    preferences().models = [{ provider: AIProviders.ANTHROPIC, name }];
    preferences().activeProvider = AIProviders.ANTHROPIC;
  };

  it("runs the tool loop with the cache and the thinking, which goes back signed, also when it is empty", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "http://elsewhere.local");
    vi.mocked(Main.Util.fetch)
      .mockImplementationOnce(
        async () =>
          message(
            [
              { type: "thinking", thinking: "", signature: "signed" },
              { type: "tool_use", id: "toolu_1", name: "freelens_cluster_version", input: {} },
            ],
            "tool_use",
          ) as never,
      )
      .mockImplementationOnce(async () => message([{ type: "text", text: "It is v1.38.0" }]) as never);
    await selectClaude("claude-fable-5-2");
    preferences().openAIReasoningEffort = "high";

    const result = await generateText({
      model: await getModel(),
      prompt: "Which version?",
      tools: version(),
      stopWhen: isStepCount(2),
    });

    expect(result.text).toBe("It is v1.38.0");
    expect(result.steps[0]?.usage).toMatchObject({
      inputTokens: 33,
      inputTokenDetails: { cacheReadTokens: 20, cacheWriteTokens: 10 },
    });
    const [first, second] = requestsSent();
    expect(first?.url).toBe("https://api.anthropic.com/v1/messages");
    expect(first?.headers.get("x-api-key")).toBe("anthropic-key");
    expect(first?.headers.get("anthropic-beta")).toContain("thinking-binding-controls");
    expect(first?.body).toMatchObject({
      model: "claude-fable-5-2",
      cache_control: { type: "ephemeral" },
      thinking: {
        type: "adaptive",
        display: "summarized",
        block_binding: { prefix_mismatch_behavior: "drop_block" },
      },
      output_config: { effort: "high" },
    });
    expect(first?.body.temperature).toBeUndefined();
    expect(second?.body.messages[1].content).toMatchObject([
      { type: "thinking", thinking: "", signature: "signed" },
      { type: "tool_use", id: "toolu_1" },
    ]);
  });

  it("gives an older model, named with a date, a budget for the reasoning effort only", async () => {
    vi.mocked(Main.Util.fetch).mockImplementation(async () => message([{ type: "text", text: "ok" }]) as never);
    await selectClaude("claude-haiku-4-5-20251001");

    await generateText({ model: await getModel(), prompt: "hi" });
    preferences().openAIReasoningEffort = "low";
    await generateText({ model: await getModel(), prompt: "hi" });

    const [plain, low] = requestsSent();
    expect(plain?.body.thinking).toBeUndefined();
    expect(low?.body.thinking).toMatchObject({ type: "enabled", budget_tokens: expect.any(Number) });
    expect(low?.body.output_config).toBeUndefined();
  });

  it("goes on from a conversation with another provider", async () => {
    vi.mocked(Main.Util.fetch).mockImplementation(async () => message([{ type: "text", text: "ok" }]) as never);
    await selectClaude("claude-opus-5-6");
    const call = { toolCallId: "functions.freelens_cluster_version:0", toolName: "freelens_cluster_version" };

    await generateText({
      model: await getModel(),
      tools: version(),
      messages: [
        { role: "user", content: "Which version?" },
        {
          role: "assistant",
          content: [
            {
              type: "reasoning",
              text: "of OpenAI",
              providerOptions: { openai: { reasoningEncryptedContent: "encrypted" } },
            },
            { type: "tool-call", ...call, input: {} },
          ],
        },
        { role: "tool", content: [{ type: "tool-result", ...call, output: { type: "text", value: "v1.38.0" } }] },
        { role: "user", content: "And now?" },
      ],
    });

    const [, assistant, results] = requestsSent()[0]?.body.messages ?? [];
    expect(assistant.content).toEqual([
      { type: "tool_use", id: "functions_freelens_cluster_version_0", name: "freelens_cluster_version", input: {} },
    ]);
    expect(results.content[0]).toMatchObject({
      type: "tool_result",
      tool_use_id: "functions_freelens_cluster_version_0",
    });
  });
});

describe("the models of Google", () => {
  it("runs the tool loop with the thoughts, whose signature goes back", async () => {
    const answer = (parts: Record<string, unknown>[]) =>
      json({
        candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 1, totalTokenCount: 4 },
      });
    vi.mocked(Main.Util.fetch)
      .mockImplementationOnce(
        async () =>
          answer([
            { text: "I need the version", thought: true },
            { functionCall: { name: "freelens_cluster_version", args: {} }, thoughtSignature: "signed" },
          ]) as never,
      )
      .mockImplementationOnce(async () => answer([{ text: "It is v1.38.0" }]) as never);
    await credentials.set(PROVIDERS[AIProviders.GOOGLE].credential, "google-key");
    preferences().models = [{ provider: AIProviders.GOOGLE, name: "gemini-4-carbon" }];
    preferences().activeProvider = AIProviders.GOOGLE;
    // The nearest effort that the model has.
    preferences().openAIReasoningEffort = "max";

    const result = await generateText({
      model: await getModel(),
      prompt: "Which version?",
      tools: version(),
      stopWhen: isStepCount(2),
    });

    expect(result.text).toBe("It is v1.38.0");
    expect(result.steps[0]?.reasoningText).toBe("I need the version");
    const [first, second] = requestsSent();
    expect(first?.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-4-carbon:generateContent");
    expect(first?.headers.get("x-goog-api-key")).toBe("google-key");
    expect(first?.body.generationConfig).toEqual({
      thinkingConfig: { includeThoughts: true, thinkingLevel: "high" },
    });
    expect(JSON.stringify(second?.body.contents)).toContain('"thoughtSignature":"signed"');
  });
});
