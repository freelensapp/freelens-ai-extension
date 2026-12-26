import { describe, expect, it } from "vitest";
import { ASK_TIME_RANGES, type AskTarget, buildAskPrompt, DEFAULT_ASK_TIME_RANGE, presetsFor, sourcesFor } from "./ask";

const pod: AskTarget = { object: { kind: "Pod", namespace: "default", name: "web" } };
const node: AskTarget = { object: { kind: "Node", name: "worker" } };
const event: AskTarget = { ...pod, event: { reason: "BackOff", message: "Back-off restarting\nfailed container" } };

const defaults = (target: AskTarget) =>
  sourcesFor(target)
    .filter((source) => source.isDefault(target))
    .map((source) => source.id);

describe("ask", () => {
  it.each(["Pod", "Deployment", "DaemonSet", "StatefulSet", "Service", "Node"])(
    "has a question to start with and context to read for a %s",
    (kind) => {
      const target = { object: { kind, name: "x" } };
      expect(presetsFor(target).length).toBeGreaterThan(1);
      expect(defaults(target)).toContain("manifest");
    },
  );

  it("offers what fits the kind", () => {
    expect(presetsFor(pod).map((preset) => preset.id)).toContain("crash");
    expect(presetsFor(node).map((preset) => preset.id)).not.toContain("crash");
    expect(defaults(pod)).toEqual(["manifest", "events", "logs"]);
    expect(sourcesFor(node).map((source) => source.id)).toEqual(["manifest", "events", "related"]);
  });

  it("asks about an event with its message quoted, and nothing about its object alone", () => {
    const presets = presetsFor(event);
    expect(presets.map((preset) => preset.id)).toEqual(["explain-event", "event-cause"]);
    expect(presets[0].question(event)).toBe(
      "Explain this event of `Pod default/web` (BackOff):\n\n> Back-off restarting\n> failed container",
    );
  });

  it("names a custom resource with its API version, and never takes it for a built-in kind", () => {
    const service: AskTarget = {
      object: { apiVersion: "serving.knative.dev/v1", kind: "Service", namespace: "default", name: "web" },
    };
    expect(presetsFor(service).map((preset) => preset.id)).toEqual(["problems", "not-ready", "configuration"]);
    expect(sourcesFor(service).map((source) => source.id)).toEqual(["manifest", "events", "related"]);
    expect(buildAskPrompt(service, "Why?", ["manifest", "related"], DEFAULT_ASK_TIME_RANGE)).toBe(
      "Why?\n\nRead these before you answer:\n\n" +
        "- the manifest and status of `serving.knative.dev/v1 Service default/web`\n" +
        "- the objects related to `serving.knative.dev/v1 Service default/web`: its owner, what it refers to or creates, and what uses it",
    );
  });

  it.each([
    ["apps/v1", "Deployment"],
    ["networking.k8s.io/v1", "Ingress"],
    ["storage.k8s.io/v1", "StorageClass"],
  ])("takes %s %s for a built-in kind, and leaves its API version out", (apiVersion, kind) => {
    const target = { object: { apiVersion, kind, name: "web" } };
    expect(presetsFor(target)[0].question(target)).toContain(`\`${kind} web\``);
    expect(presetsFor(target).map((preset) => preset.id)).not.toContain("not-ready");
  });

  it.each(["gateway.networking.k8s.io/v1", "snapshot.storage.k8s.io/v1"])(
    "takes the group of %s for a custom resource's, whatever its suffix",
    (apiVersion) => {
      const target = { object: { apiVersion, kind: "Anything", name: "web" } };
      expect(presetsFor(target).map((preset) => preset.id)).toContain("not-ready");
    },
  );

  it("offers the logs, but no rollout history, for a workload that keeps no revisions", () => {
    const job = { object: { apiVersion: "batch/v1", kind: "Job", namespace: "default", name: "backup" } };
    expect(defaults(job)).toEqual(["manifest", "events", "logs"]);
    expect(sourcesFor(job).map((source) => source.id)).not.toContain("rollout");
    expect(presetsFor(job).map((preset) => preset.id)).toContain("crash");
  });

  it("names the ticked context, with the time range where it applies", () => {
    expect(buildAskPrompt(pod, " Why? ", ["logs", "manifest"], ASK_TIME_RANGES[2])).toBe(
      "Why?\n\nRead these before you answer:\n\n" +
        "- the manifest and status of `Pod default/web`\n" +
        "- the logs of `Pod default/web`, and of the previous container where one restarted (last 6 hours)",
    );
  });

  it("is the question alone when nothing is ticked, or only what the target does not have", () => {
    expect(buildAskPrompt(pod, "Why?", [], DEFAULT_ASK_TIME_RANGE)).toBe("Why?");
    expect(buildAskPrompt(node, "Why?", ["logs"], DEFAULT_ASK_TIME_RANGE)).toBe("Why?");
  });
});
