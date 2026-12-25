// Summarizes a session's model-side history into a single compact summary used
// to replace that history when the conversation approaches the model's input
// token limit. The decision math and prompt assembly are the pure helpers in
// session-compaction.ts; this module owns the impure model call.

import { generateText, type LanguageModel } from "ai";
import {
  buildSummaryPrompt,
  type HistoryMessageLike,
  toSummarizableMessages,
} from "../../common/service/session-compaction";
import { assertNotDeclined } from "./describe-error";

export interface SessionCompactionService {
  // Summarize the given model-side history into a single compact summary string.
  // Returns an empty string when there is nothing to summarize.
  summarize(messages: HistoryMessageLike[], signal: AbortSignal): Promise<string>;
}

export const useSessionCompactionService = (getModel: () => Promise<LanguageModel>): SessionCompactionService => {
  const summarize = async (messages: HistoryMessageLike[], signal: AbortSignal): Promise<string> => {
    const summarizable = toSummarizableMessages(messages);
    if (summarizable.every((message) => message.content.trim().length === 0)) {
      return "";
    }

    const { text, finishReason } = await generateText({
      model: await getModel(),
      prompt: buildSummaryPrompt(summarizable),
      abortSignal: signal,
    });
    // An empty summary would replace the conversation with nothing.
    assertNotDeclined(finishReason);
    return text.trim();
  };

  return { summarize };
};
