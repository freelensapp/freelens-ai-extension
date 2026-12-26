import { describe, expect, it } from "vitest";
import { contextUsage } from "./context-usage";

import type { ContextResponse } from "../bridge/protocol";

const response = (change: Partial<ContextResponse> = {}): ContextResponse => ({
  instructions: 100,
  tools: 300,
  toolCount: 2,
  summary: 0,
  prompts: 10,
  answers: 20,
  toolCalls: 0,
  toolResults: 70,
  turns: 1,
  maxTurns: 5,
  largestResults: [],
  ...change,
});

const sizes = ({ parts }: ReturnType<typeof contextUsage>) =>
  Object.fromEntries(parts.map(({ name, tokens }) => [name, tokens]));

describe("contextUsage", () => {
  it("shows what the provider counted beyond the estimates as other", () => {
    const usage = contextUsage(response(), 550);

    expect(sizes(usage)).toEqual({
      instructions: 100,
      tools: 300,
      prompts: 10,
      answers: 20,
      toolResults: 70,
      other: 50,
    });
    expect(usage).toMatchObject({ total: 550, estimated: false });
  });

  it("cuts the instructions and the tools down to what the provider counted", () => {
    const usage = contextUsage(response(), 301);

    expect(sizes(usage)).toEqual({ instructions: 50, tools: 151, prompts: 10, answers: 20, toolResults: 70 });
    expect(usage.total).toBe(301);
  });

  it("keeps the estimates while the provider has counted nothing beside the conversation", () => {
    const empty = { prompts: 0, answers: 0, toolResults: 0 };

    expect(contextUsage(response(empty), 0)).toMatchObject({ total: 400, estimated: true });
    expect(contextUsage(response({ ...empty, summary: 60 }), 60)).toMatchObject({ total: 460, estimated: true });
  });

  it("does without instructions and tools", () => {
    expect(sizes(contextUsage(response({ instructions: 0, tools: 0 }), 130))).toEqual({
      prompts: 10,
      answers: 20,
      toolResults: 70,
      other: 30,
    });
  });
});
