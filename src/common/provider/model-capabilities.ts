// Model-specific behavior is decided by heuristics on the model name instead of
// a hardcoded enum, so adding a new model needs no code changes. Extend the
// pattern table below when a new family needs different handling.

import { DEFAULT_OPENAI_BASE_URL } from "./ai-models";

// OpenAI reasoning models (o-series, gpt-5.x, gpt-6.x).
const REASONING_MODEL_PATTERNS: RegExp[] = [/(^|\/)o\d/i, /gpt-5/i, /gpt-6/i];

export const isReasoningModel = (modelName: string): boolean =>
  REASONING_MODEL_PATTERNS.some((pattern) => pattern.test(modelName));

// The models of OpenAI, reasoning or not, but for the open-weight gpt-oss, which
// others serve.
export const isOpenAIModel = (modelName: string): boolean =>
  /(^|\/)(o\d|gpt-(?!oss)|chatgpt)/i.test(modelName) || isReasoningModel(modelName);

// Models that answer a request with a `temperature` with an error: the reasoning
// models of OpenAI, and Claude since Opus 5. An older Claude takes one, and does
// without it too. A gateway can have an alias that names only the vendor.
const NO_TEMPERATURE_PATTERNS: RegExp[] = [/claude/i, /anthropic/i];

export const supportsTemperature = (modelName: string): boolean =>
  !isReasoningModel(modelName) && !NO_TEMPERATURE_PATTERNS.some((pattern) => pattern.test(modelName));

// Models that take a reasoning effort. An endpoint other than the OpenAI API gets
// the value as it is and can refuse it for a model that does not reason, so a
// family is named here rather than tried. Claude is not one of them: through an
// OpenAI-compatible endpoint its thinking blocks do not come back with the results
// of the tools, which the models with a thinking budget refuse.
const REASONING_EFFORT_PATTERNS: RegExp[] = [/deepseek/i, /qwen/i];

export const acceptsReasoningEffort = (modelName: string): boolean =>
  isReasoningModel(modelName) || REASONING_EFFORT_PATTERNS.some((pattern) => pattern.test(modelName));

// Models whose function tools work only through the Responses API. The GPT-6
// family answers tool calls on Chat Completions with an error (GPT-6 Luna and
// GPT-6.1 Terra only with reasoning effort `none`, which the preferences do not
// offer). The other patterns are models that OpenAI serves on Responses only or
// first (`gpt-5.6`, the `-pro` models, `codex`), so that they get the same
// request options as GPT-6.
const RESPONSES_API_MODEL_PATTERNS: RegExp[] = [/gpt-6/i, /gpt-5\.6/i, /gpt-5\.\d+-pro/i, /codex/i];

export const requiresResponsesApi = (modelName: string): boolean =>
  RESPONSES_API_MODEL_PATTERNS.some((pattern) => pattern.test(modelName));

// - `responses`: `@ai-sdk/openai`, Responses API, for the OpenAI API itself, and
//   for the models that take tools only there.
// - `compatible`: `@ai-sdk/openai-compatible`, Chat Completions, for any other
//   base URL (LiteLLM, vLLM, Ollama, DeepSeek).
export type OpenAIModelApi = "responses" | "compatible";

const normalizeBaseUrl = (baseUrl: string) => baseUrl.trim().replace(/\/+$/, "");

export const isOpenAIBaseUrl = (baseUrl: string): boolean =>
  normalizeBaseUrl(baseUrl) === normalizeBaseUrl(DEFAULT_OPENAI_BASE_URL);

// The OpenAI API gets every model through Responses: on Chat Completions the
// AI SDK turns the reasoning of GPT-5.4 and later off as soon as there are tools,
// whatever effort is asked for. Another base URL gets there only the models that
// take their tools nowhere else: a gateway such as LiteLLM serves Responses too.
export const openAIModelApi = (modelName: string, baseUrl: string): OpenAIModelApi =>
  requiresResponsesApi(modelName) || isOpenAIBaseUrl(baseUrl) ? "responses" : "compatible";

// What the list of a provider has next to its chat models: embeddings, images, audio,
// video, moderation, models of the old completions API, and agents that take only the
// tools of their provider. Only the picker of the preferences asks, where a name that
// is hidden by mistake can still be typed.
const NOT_CHAT_PATTERNS: RegExp[] = [
  /embed|rerank|moderation|guard/i,
  /image|imagen|nano-banana|dall-e|sora|veo-|genie|diffusion/i,
  /whisper|tts|audio|realtime|transcribe|speech|lyria|(^|[-\/])live(-|$)/i,
  /babbage|davinci|turbo-instruct|(^|\/)aqa$/i,
  /deep-research|computer-use|antigravity/i,
];

export const isChatModel = (modelName: string): boolean =>
  !NOT_CHAT_PATTERNS.some((pattern) => pattern.test(modelName));

// DeepSeek models emit native tool calls in their "DSML" markup
// (`<｜｜DSML｜｜invoke name="...">`). OpenAI-compatible endpoints that lack a
// server-side tool-call parser leak this markup into the assistant text instead
// of returning structured `tool_calls`, so no tool ever runs. For these models
// a middleware recovers the tool calls from the markup (see
// `dsml-middleware.ts`). Extend the pattern list when another family is
// found to emit the same markup.
const DSML_TOOL_CALL_PATTERNS: RegExp[] = [/deepseek/i];

export const emitsDsmlToolCalls = (modelName: string): boolean =>
  DSML_TOOL_CALL_PATTERNS.some((pattern) => pattern.test(modelName));

// Claude models before 4.6, which think within a budget of tokens, or not at all,
// and refuse adaptive thinking. The names can end with a date, and have a prefix of
// the vendor on a gateway; the catalogue of the AI SDK knows neither, nor the older
// models. A newer model that nobody has listed yet counts as adaptive.
export const lacksAdaptiveThinking = (modelName: string): boolean =>
  /claude-(\d|[a-z]+-4(?![-.]([6-9]|\d\d)(?!\d)))/i.test(modelName);

// Claude models that check, when their thinking comes back, that nothing before it
// has changed: Opus, Sonnet and Haiku since 5.5, Fable and Mythos since 5.1.
export const bindsThinkingToHistory = (modelName: string): boolean =>
  /claude-[a-z]+-(5[-.][1-9]|[6-9])(?!\d)/i.test(modelName);

// Gemini models that think, and return a summary of it when they are asked to. An
// older one, or a Gemma, refuses the request for it.
export const showsThoughts = (modelName: string): boolean => /gemini-(?!1|2\.0)/i.test(modelName);
