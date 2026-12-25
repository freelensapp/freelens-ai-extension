// What the chat shows of a tool call and of its result. The transcript on disk
// keeps both, so they have no value of a Secret, as far as the library can tell.

import { isSensitiveRead, maskSecretInput } from "@freelensapp/agent-tools";
import { stringify as stringifyYaml } from "yaml";

import type { ToolCallView, ToolResultView } from "../../../common/bridge/protocol";

// The most of a result the transcript keeps; the model gets all of it.
export const MAX_RESULT_LENGTH = 2000;

export const HIDDEN_RESULT = "(the values of a Secret are not shown here)";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

// The command line of kubectl and helm, or the object the call is about.
const summarize = (input: unknown): string => {
  const { args, kind, namespace, name, manifest } = isRecord(input) ? input : {};
  if (Array.isArray(args)) {
    return args.join(" ");
  }
  const object = isRecord(manifest) ? manifest : {};
  const metadata = isRecord(object.metadata) ? object.metadata : {};
  const objectName = textOf(name) || textOf(metadata.name);
  const objectNamespace = textOf(namespace) || textOf(metadata.namespace);
  const qualifiedName = objectNamespace && objectName ? `${objectNamespace}/${objectName}` : objectName;
  return [textOf(kind) || textOf(object.kind), qualifiedName].filter(Boolean).join(" ");
};

export const describeCall = (toolName: string, input: unknown): Pick<ToolCallView, "input" | "summary"> => {
  const shown = maskSecretInput(toolName, input);
  return { input: stringifyYaml(shown).trimEnd(), summary: summarize(shown) };
};

// The result of an MCP server is a list of parts, most often of one text.
const resultText = (output: unknown): string => {
  if (typeof output === "string") {
    return output;
  }
  if (isRecord(output) && Array.isArray(output.content)) {
    return output.content
      .map((part) => {
        if (isRecord(part) && part.type === "text") {
          return textOf(part.text);
        }
        return `(${isRecord(part) ? textOf(part.type) : "unknown"} content)`;
      })
      .join("\n");
  }
  return output === undefined || output === null ? "" : stringifyYaml(output);
};

const shorten = (text: string): string =>
  text.length > MAX_RESULT_LENGTH
    ? `${text.slice(0, MAX_RESULT_LENGTH)}\n... (${text.length - MAX_RESULT_LENGTH} more characters)`
    : text;

export const describeResult = (
  toolName: string,
  input: unknown,
  output: unknown,
): Pick<ToolResultView, "result" | "outcome"> => {
  // An MCP server reports a failure of its tool as a result.
  const failed = isRecord(output) && output.isError === true;
  if (!failed && isSensitiveRead(toolName, isRecord(input) ? input : {})) {
    return { outcome: "success", result: HIDDEN_RESULT };
  }
  return { outcome: failed ? "error" : "success", result: shorten(resultText(output).trimEnd()) };
};

export const describeFailure = (error: unknown): Pick<ToolResultView, "result" | "outcome"> => ({
  outcome: "error",
  result: shorten(error instanceof Error ? error.message : String(error)),
});
