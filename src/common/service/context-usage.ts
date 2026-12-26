import type { ContextResponse } from "../bridge/protocol";

export type ContextPartName =
  "instructions" | "tools" | "summary" | "prompts" | "answers" | "toolCalls" | "toolResults" | "other";

export interface ContextUsage {
  // Those that take any room.
  parts: { name: ContextPartName; tokens: number }[];
  total: number;
  // The model has not counted a request with this conversation yet.
  estimated: boolean;
}

/**
 * The parts of the context, which add up to `measuredTokens`, the size that the
 * ring of the prompt field shows. That one includes what the provider counted
 * beside the conversation, so the instructions and the tools, whose size is only
 * estimated, get no more than that, and what is left over is `other`.
 *
 * Before the first answer, and right after a compaction, nothing beside the
 * conversation has been counted, and the estimates stand as they are.
 */
export const contextUsage = (
  { instructions, tools, summary, prompts, answers, toolCalls, toolResults }: ContextResponse,
  measuredTokens: number,
): ContextUsage => {
  const beside = measuredTokens - (summary + prompts + answers + toolCalls + toolResults);
  const estimated = beside <= 0;
  const fixed = instructions + tools;
  const scale = estimated || fixed === 0 ? 1 : Math.min(1, beside / fixed);
  const scaledInstructions = Math.round(instructions * scale);
  const scaledTools = Math.round(fixed * scale) - scaledInstructions;
  const sizes: Record<ContextPartName, number> = {
    instructions: scaledInstructions,
    tools: scaledTools,
    summary,
    prompts,
    answers,
    toolCalls,
    toolResults,
    other: estimated ? 0 : beside - scaledInstructions - scaledTools,
  };
  const parts = (Object.keys(sizes) as ContextPartName[])
    .map((name) => ({ name, tokens: sizes[name] }))
    .filter(({ tokens }) => tokens > 0);
  return { parts, total: parts.reduce((sum, { tokens }) => sum + tokens, 0), estimated };
};
