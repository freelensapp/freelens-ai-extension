// What fills the context of the model, for the "Context" dialog of the chat.

import { asSchema, type ModelMessage, type ToolSet } from "ai";
import { approximateTokenCount } from "../../common/provider/token-estimate";
import { HISTORY_TURNS, isSummaryMessage, partText } from "./conversation";
import { describeCall } from "./tools/tool-display";

import type { ContextResponse, ToolResultSize } from "../../common/bridge/protocol";

const LARGEST_RESULTS = 3;

/** The approximate size of the tools as every request describes them to the model. */
export const toolDefinitionTokens = async (tools: ToolSet): Promise<number> => {
  const definitions = await Promise.all(
    Object.entries(tools).map(async ([name, { description, inputSchema }]) =>
      JSON.stringify({ name, description, parameters: await asSchema(inputSchema).jsonSchema }),
    ),
  );
  return definitions.reduce((sum, definition) => sum + approximateTokenCount(definition), 0);
};

type ConversationUsage = Omit<ContextResponse, "instructions" | "tools" | "toolCount">;

/** The approximate size of each part of the stored conversation. */
export const conversationUsage = (messages: readonly ModelMessage[]): ConversationUsage => {
  const usage = { summary: 0, prompts: 0, answers: 0, toolCalls: 0, toolResults: 0 };
  const summaries = new Map<string, string>();
  const results: ToolResultSize[] = [];
  let turns = 0;
  for (const message of messages) {
    if (message.role === "user") {
      turns += 1;
    }
    const parts =
      typeof message.content === "string" ? [{ type: "text" as const, text: message.content }] : message.content;
    for (const part of parts) {
      const tokens = approximateTokenCount(partText(part));
      if (part.type === "tool-call") {
        usage.toolCalls += tokens;
        summaries.set(part.toolCallId, describeCall(part.toolName, part.input).summary);
      } else if (part.type === "tool-result") {
        usage.toolResults += tokens;
        results.push({ toolName: part.toolName, summary: summaries.get(part.toolCallId) ?? "", tokens });
      } else if (message.role === "user") {
        usage[isSummaryMessage(message) ? "summary" : "prompts"] += tokens;
      } else {
        usage.answers += tokens;
      }
    }
  }
  const largestResults = results
    .filter(({ tokens }) => tokens > 0)
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, LARGEST_RESULTS);
  return { ...usage, turns, maxTurns: HISTORY_TURNS, largestResults };
};
