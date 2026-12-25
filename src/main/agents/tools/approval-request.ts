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
import { createTwoFilesPatch, FILE_HEADERS_ONLY } from "diff";
import { automaticModes } from "./kubernetes-tools";

import type { ApprovalDescription } from "../conversation";

type ToolInput = Record<string, unknown>;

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

// What the API server sets itself, and an update cannot change.
const SERVER_METADATA = ["creationTimestamp", "generation", "resourceVersion", "selfLink", "uid"];

// The live object without what the server keeps whatever the manifest says, so
// that the diff has only what the update removes.
const withoutServerFields = (live: Record<string, unknown>, proposed: Record<string, unknown>) => {
  const metadata = isRecord(proposed.metadata) ? proposed.metadata : {};
  const keep = (from: object, proposal: object, fields: string[]) =>
    Object.fromEntries(Object.entries(from).filter(([key]) => key in proposal || !fields.includes(key)));
  return {
    ...keep(live, proposed, ["status"]),
    ...(isRecord(live.metadata) ? { metadata: keep(live.metadata, metadata, SERVER_METADATA) } : {}),
  };
};

// The value with the keys of its objects in the order of the reference, since
// the model writes them in an order of its own, which is no change.
const inOrderOf = (reference: unknown, value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map((item, index) => inOrderOf(Array.isArray(reference) ? reference[index] : undefined, item));
  }
  if (!isRecord(value)) {
    return value;
  }
  const order = isRecord(reference) ? reference : {};
  const keys = [...Object.keys(order).filter((key) => key in value), ...Object.keys(value)];
  return Object.fromEntries([...new Set(keys)].map((key) => [key, inOrderOf(order[key], value[key])]));
};

const diffOf = (live: Record<string, unknown>, proposed: Record<string, unknown>): string => {
  const current = withoutServerFields(live, proposed);
  const [from, to] = [toYaml(current), toYaml(inOrderOf(current, proposed))];
  return createTwoFilesPatch("current", "proposed", from, to, "", "", { headerOptions: FILE_HEADERS_ONLY });
};

/**
 * The approval request of a call: the action and its input as YAML, or the
 * command line of kubectl and helm, and the current YAML of the object it
 * changes, read when the request is built, with the diff to the new one when
 * the call replaces the whole object.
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

  const { actionTitle, proposedValue, wantsDiff } = describeApproval(toolName, shown);
  // The descriptor of a patch has the patch alone, without what it applies to.
  const proposedYaml =
    typeof proposedValue === "string"
      ? `${proposedValue}\n`
      : toYaml(toolName === "freelens_patch_resource" ? shown : proposedValue);
  const hidesSecret = isSecret || JSON.stringify(shown) !== JSON.stringify(input);
  const current = live && (isSecret ? maskSecretValues(live) : live);

  return {
    actionTitle,
    proposedYaml,
    ...(current ? { currentYaml: toYaml(current) } : {}),
    ...(wantsDiff && isRecord(current) && isRecord(proposedValue) ? { diff: diffOf(current, proposedValue) } : {}),
    ...(hidesSecret ? { hidesSecret } : {}),
    automaticModes: automaticModes(toolName, input),
  };
};
