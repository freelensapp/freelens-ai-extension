import { generateText, wrapLanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";
import { contextFitMiddleware, fitToContext } from "./context-fit";
import { messageText } from "./conversation";

import type { ModelMessage } from "ai";

const call = (toolCallId: string): ModelMessage => ({
  role: "assistant",
  content: [{ type: "tool-call", toolCallId, toolName: "list", input: {} }],
});
const result = (toolCallId: string, value: string): ModelMessage => ({
  role: "tool",
  content: [{ type: "tool-result", toolCallId, toolName: "list", output: { type: "text", value } }],
});

describe("fitToContext", () => {
  it("leaves alone what fits", () => {
    const messages = [{ role: "user" as const, content: "list" }, call("1"), result("1", "a pod")];

    expect(fitToContext(messages, 16_384, 4000)).toEqual({ messages, cut: false });
  });

  it("cuts the large result and keeps the small one, within the context", () => {
    const messages = [call("1"), result("1", "small"), call("2"), result("2", "x".repeat(66_000))];

    const { messages: fitted, cut } = fitToContext(messages, 16_384, 4000);

    expect(cut).toBe(true);
    expect(fitted.slice(0, 3)).toEqual(messages.slice(0, 3));
    const text = messageText(fitted[3]);
    expect(text).toMatch(/^x+\n\n\[Cut here: these are the first \d+ of 66000 characters/);
    expect(text.length / 2.7 + 4000).toBeLessThan(16_384 * 0.81);
    expect(text.length).toBeGreaterThan(20_000);
  });

  it("shares the context between large results, whatever their type", () => {
    const json: ModelMessage = {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "2",
          toolName: "list",
          output: { type: "json", value: { pods: "y".repeat(40_000) } },
        },
      ],
    };
    const { messages } = fitToContext([result("1", "x".repeat(40_000)), json], 16_384, 4000);

    const [first, second] = messages.map((message) => messageText(message).length);
    expect(Math.abs(first - second)).toBeLessThan(10);
    expect(messageText(messages[1])).toContain('{"pods":"yyy');
  });

  it("says that the context is too small when the rest alone fills it", () => {
    expect(() => fitToContext([{ role: "user", content: "hi" }], 4096, 4300)).toThrow(
      "The context of the model has 4,096 tokens, and this request takes about 4,301",
    );
  });
});

describe("contextFitMiddleware", () => {
  const ask = async (getContextSize: () => Promise<number | undefined>, times = 1) => {
    const model = new MockLanguageModelV4({
      doGenerate: {
        content: [{ type: "text", text: "ok" }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      },
    });
    const onCut = vi.fn();
    const fitted = wrapLanguageModel({ model, middleware: contextFitMiddleware({ getContextSize, onCut }) });
    const messages: ModelMessage[] = [
      { role: "user", content: "list" },
      call("1"),
      result("1", "x".repeat(66_000)),
      { role: "user", content: "go on" },
    ];
    for (let i = 0; i < times; i++) {
      await generateText({ model: fitted, messages });
    }
    return { onCut, sizes: model.doGenerateCalls.map(({ prompt }) => JSON.stringify(prompt).length) };
  };

  it("asks for the size again after the request that loads the model", async () => {
    const getContextSize = vi.fn(async (): Promise<number | undefined> => 16_384).mockResolvedValueOnce(undefined);

    const { onCut, sizes } = await ask(getContextSize, 3);

    expect(getContextSize).toHaveBeenCalledTimes(2);
    expect(sizes[0]).toBeGreaterThan(66_000);
    expect(sizes[1]).toBeLessThan(40_000);
    expect(onCut).toHaveBeenCalledWith(16_384);
  });

  it("stops asking an endpoint that tells no size, and sends everything", async () => {
    const getContextSize = vi.fn(async () => undefined);

    const { onCut, sizes } = await ask(getContextSize, 3);

    expect(getContextSize).toHaveBeenCalledTimes(2);
    expect(Math.min(...sizes)).toBeGreaterThan(66_000);
    expect(onCut).not.toHaveBeenCalled();
  });
});
