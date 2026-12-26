// Fits a request into the context of a model whose size is known. A server such as
// LM Studio cuts what does not fit without an error: the model then never sees the
// result of its call, and makes the same call again until the run ends.

import { approximateTokenCount } from "../../common/provider/token-estimate";
import { messageText, partText } from "./conversation";

import type { LanguageModelMiddleware, ModelMessage } from "ai";

// The rest is for the reasoning and the answer, and for the error of the estimates.
const REQUEST_SHARE = 0.8;

// YAML has fewer characters per token than prose: 2.9 for a list of pods with the
// tokenizer of Qwen.
const RESULT_CHARS_PER_TOKEN = 2.7;

const cutNote = (kept: number, length: number) =>
  `\n\n[Cut here: these are the first ${kept} of ${length} characters, as the rest does not fit into your context. The same call gives the same part. Ask for less, such as one object by its name or a shorter list, or answer from this part and say that it is incomplete.]`;

// The length that every text may have for all of them to fit: a short text leaves
// its share to the longer ones, so that a large result does not displace small ones.
const sharedLength = (lengths: number[], budget: number): number => {
  let left = budget;
  const sorted = [...lengths].sort((a, b) => a - b);
  for (const [index, length] of sorted.entries()) {
    const share = left / (sorted.length - index);
    if (length > share) {
      return Math.max(0, Math.floor(share));
    }
    left -= length;
  }
  return Number.POSITIVE_INFINITY;
};

export interface FittedMessages {
  messages: ModelMessage[];
  cut: boolean;
}

/**
 * The messages with their tool results cut so that they fit into the context next to
 * the instructions and the tools. Throws when no result can make up for the rest.
 */
export const fitToContext = (
  messages: readonly ModelMessage[],
  contextSize: number,
  overheadTokens = 0,
): FittedMessages => {
  const results = messages.flatMap(({ content }) =>
    typeof content === "string" ? [] : content.filter(({ type }) => type === "tool-result").map(partText),
  );
  const resultChars = results.reduce((sum, { length }) => sum + length, 0);
  const allChars = messages.reduce((sum, message) => sum + messageText(message).length, 0);
  const fixedTokens = overheadTokens + Math.ceil((allChars - resultChars) / 4);
  const available = contextSize * REQUEST_SHARE - fixedTokens;
  if (available <= 0) {
    const size = contextSize.toLocaleString("en-US");
    throw new Error(
      `The context of the model has ${size} tokens, and this request takes about ${fixedTokens.toLocaleString("en-US")} without the results of the tools, which leaves too little for them and for an answer. Load the model with a larger context, or clear the chat if it is a long one.`,
    );
  }
  const maxLength = sharedLength(
    results.map(({ length }) => length),
    available * RESULT_CHARS_PER_TOKEN,
  );
  if (maxLength === Number.POSITIVE_INFINITY) {
    return { messages: [...messages], cut: false };
  }
  const fitted = messages.map((message) => {
    if (typeof message.content === "string") {
      return message;
    }
    const content = message.content.map((part) => {
      const text = part.type === "tool-result" ? partText(part) : "";
      if (text.length <= maxLength) {
        return part;
      }
      const kept = Math.max(0, maxLength - cutNote(text.length, text.length).length);
      return { ...part, output: { type: "text", value: text.slice(0, kept) + cutNote(kept, text.length) } };
    });
    return { ...message, content } as ModelMessage;
  });
  return { messages: fitted, cut: true };
};

export interface ContextFitOptions {
  getContextSize: (load: { signal?: AbortSignal }) => Promise<number | undefined>;
  // The results were cut for the context of this size.
  onCut: (contextSize: number) => void;
}

/**
 * Cuts the tool results of every request of a run to the context of the model. The
 * stored conversation keeps them whole, for a model with a larger one.
 */
export const contextFitMiddleware = ({ getContextSize, onCut }: ContextFitOptions): LanguageModelMiddleware => {
  let contextSize: number | undefined;
  // With LM Studio the first request can be the one that loads the model, so a size that
  // is not known then is asked for once more, and an endpoint that tells none only twice.
  let attempts = 2;
  return {
    specificationVersion: "v4",
    transformParams: async ({ params }) => {
      if (contextSize === undefined && attempts > 0) {
        attempts -= 1;
        contextSize = await getContextSize({ signal: params.abortSignal });
      }
      if (contextSize === undefined) {
        return params;
      }
      const tools = approximateTokenCount(JSON.stringify(params.tools ?? []));
      const { messages, cut } = fitToContext(params.prompt as unknown as ModelMessage[], contextSize, tools);
      if (cut) {
        onCut(contextSize);
      }
      return { ...params, prompt: messages as unknown as typeof params.prompt };
    },
  };
};
