// What the chat shows of a call of a Kubernetes tool that waits on the user's
// approval. It has no value of a Secret, and the transcript on disk, which
// keeps it, has none either. The call itself runs with the input of the model:
// a masked one would write the masks to the cluster.

import {
  type ApprovalTarget,
  describeApproval,
  type KubeClient,
  maskSecretInput,
  maskSecretValues,
  stripManagedFields,
  toYaml,
} from "@freelensapp/agent-tools";

import type { ApprovalDescription } from "../conversation";

type ToolInput = Record<string, unknown>;

const HIDDEN_NOTE = "# The values of Secrets are hidden here. The agent has them.\n";

// What the library shows in place of a value.
const MASK = maskSecretValues({ data: { value: "" } }).data.value;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Tells which values of a masked Secret, or of a patch of one, are not those of
// the live Secret: all masks look alike, and the user has to see what changes.
const markChanges = (masked: unknown, original: unknown, live: object): unknown => {
  if (!isRecord(masked) || !isRecord(original)) {
    return masked;
  }
  const current = "data" in live && isRecord(live.data) ? live.data : {};
  const mark = (field: "data" | "stringData", encode: (value: unknown) => string) => {
    const values = original[field];
    if (!isRecord(values)) {
      return {};
    }
    const marked = Object.entries(values).map(([key, value]) => {
      if (value === null) {
        return [key, null];
      }
      if (!Object.hasOwn(current, key)) {
        return [key, `${MASK} (new)`];
      }
      return [key, encode(value) === current[key] ? MASK : `${MASK} (changed)`];
    });
    return { [field]: Object.fromEntries(marked) };
  };
  return {
    ...masked,
    ...mark("data", String),
    ...mark("stringData", (value) => Buffer.from(String(value)).toString("base64")),
  };
};

// The object a call changes as it is now, or `undefined` when it cannot be
// read: a missing backup never blocks the approval.
const readTarget = async (client: KubeClient, target: ApprovalTarget | undefined) => {
  if (!target) {
    return undefined;
  }
  try {
    return stripManagedFields(await client.read(target));
  } catch {
    return undefined;
  }
};

/**
 * The approval request of a call: the action and its input as YAML, or the
 * command line of kubectl and helm, and the current YAML of the object it
 * changes, read when the request is built.
 */
export const describeToolCall = async (
  toolName: string,
  input: ToolInput,
  client: KubeClient,
): Promise<ApprovalDescription> => {
  const { target } = describeApproval(toolName, input);
  const live = await readTarget(client, target);
  const isSecret = target?.kind === "Secret";

  let shown = maskSecretInput(toolName, input);
  if (isSecret && live) {
    shown = { ...shown };
    for (const field of ["manifest", "patch"]) {
      if (field in shown) {
        shown[field] = markChanges(shown[field], input[field], live);
      }
    }
  }

  const { actionTitle, proposedValue } = describeApproval(toolName, shown);
  const isCommand = typeof proposedValue === "string";
  // The descriptor of a patch has the patch alone, without what it applies to.
  const action = isCommand
    ? `${proposedValue}\n`
    : toYaml(toolName === "freelens_patch_resource" ? shown : proposedValue);
  const hidesSecret = isSecret || JSON.stringify(shown) !== JSON.stringify(input);
  const actionString = hidesSecret ? HIDDEN_NOTE + action : action;

  return {
    question: "Do you want to approve this action?",
    options: ["yes", "no"],
    actionToApprove: { action: actionTitle },
    actionString,
    resourcesString: live && toYaml(isSecret ? maskSecretValues(live) : live),
    // The Markdown fallback of the action.
    requestString: `\`\`\`${isCommand ? "text" : "yaml"}\n${actionString}\`\`\``,
  };
};
