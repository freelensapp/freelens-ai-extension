/**
 * What the agent asks the user about before it runs, chosen per cluster in the
 * chat, in the order of its selector. The modes are those of
 * freelens-for-claude-extension, but for its `plan`, which is a mode of Claude
 * Code. Which calls each one runs is decided in main, by `automaticModes` of
 * src/main/agents/tools/kubernetes-tools.ts.
 *
 * - `manual`: every change, and the reads that the preferences ask about.
 * - `acceptEdits`: runs the tools that create, update or patch a resource, and
 *   the reads, but for the values of Secrets.
 * - `auto`: runs everything but a destructive call and the values of Secrets.
 * - `yolo`: runs everything, and is offered only while a preference allows it.
 */
export const PERMISSION_MODES = ["manual", "acceptEdits", "auto", "yolo"] as const;

export type PermissionMode = (typeof PERMISSION_MODES)[number];

/** The modes that a restart of Freelens keeps; after one the others are `manual` again. */
export type PersistedPermissionMode = Extract<PermissionMode, "manual" | "acceptEdits">;

export const isPersistedMode = (mode: unknown): mode is PersistedPermissionMode =>
  mode === "manual" || mode === "acceptEdits";
