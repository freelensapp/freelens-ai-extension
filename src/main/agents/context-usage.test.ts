import { dynamicTool, jsonSchema, type ModelMessage, tool } from "ai";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { conversationUsage, toolDefinitionTokens } from "./context-usage";
import { approximateConversationTokens, summaryMessage } from "./conversation";

const call = (toolCallId: string, toolName: string, input: unknown): ModelMessage => ({
  role: "assistant",
  content: [
    { type: "reasoning", text: "x".repeat(400) },
    { type: "text", text: "Let me look." },
    { type: "tool-call", toolCallId, toolName, input },
  ],
});

const result = (toolCallId: string, toolName: string, length: number): ModelMessage => ({
  role: "tool",
  content: [{ type: "tool-result", toolCallId, toolName, output: { type: "text", value: "x".repeat(length) } }],
});

describe("conversationUsage", () => {
  it("sorts the conversation into its parts, which add up to its size", () => {
    const messages: ModelMessage[] = [
      summaryMessage("The pods were fine."),
      { role: "user", content: "list the pods" },
      call("1", "freelens_resources", { kind: "Pod", namespace: "shop" }),
      result("1", "freelens_resources", 4000),
      { role: "assistant", content: "Two pods run." },
    ];

    const { summary, prompts, answers, toolCalls, toolResults, ...rest } = conversationUsage(messages);

    expect({ prompts, answers, toolResults }).toEqual({ prompts: 4, answers: 3 + 4, toolResults: 1000 });
    expect(summary).toBeGreaterThan(0);
    expect(toolCalls).toBeGreaterThan(0);
    // Rounded up for every part here, and for every message there.
    const difference = summary + prompts + answers + toolCalls + toolResults - approximateConversationTokens(messages);
    expect(Math.abs(difference)).toBeLessThan(3);
    expect(rest).toEqual({
      turns: 2,
      maxTurns: 5,
      largestResults: [{ toolName: "freelens_resources", summary: "Pod", tokens: 1000 }],
    });
  });

  it("names the three largest results, the largest first", () => {
    const messages = [40, 400, 80, 200].flatMap((length, index) => [
      call(`${index}`, "freelens_kubectl", { args: ["get", `kind-${index}`] }),
      result(`${index}`, "freelens_kubectl", length),
    ]);

    expect(conversationUsage(messages).largestResults).toEqual([
      { toolName: "freelens_kubectl", summary: "get kind-1", tokens: 100 },
      { toolName: "freelens_kubectl", summary: "get kind-3", tokens: 50 },
      { toolName: "freelens_kubectl", summary: "get kind-2", tokens: 20 },
    ]);
  });
});

describe("toolDefinitionTokens", () => {
  it("counts the description and the schema of a tool, of zod and of an MCP server", async () => {
    const short = tool({ description: "Lists", inputSchema: z.object({}) });
    const long = tool({ description: "Lists", inputSchema: z.object({ kind: z.string().describe("x".repeat(400)) }) });
    const mcp = dynamicTool({
      description: "x".repeat(400),
      inputSchema: jsonSchema({ type: "object" }),
      execute: async () => "",
    });

    const size = await toolDefinitionTokens({ short });

    expect(size).toBeGreaterThan(0);
    expect(await toolDefinitionTokens({ short, long })).toBeGreaterThan(size * 2 + 100);
    expect(await toolDefinitionTokens({ mcp })).toBeGreaterThan(100);
    expect(await toolDefinitionTokens({})).toBe(0);
  });
});
