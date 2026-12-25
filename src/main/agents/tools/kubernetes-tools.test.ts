import { disposeKubeClient, getKubeClient, ProcessRegistry } from "@freelensapp/agent-tools";
import { beforeEach, describe, expect, it } from "vitest";
import { createFakeKubeJsonApi, installFakeClusters } from "../../../../test/kube-json-api";
import { PreferencesStore } from "../../../common/store";
import { automaticModes, buildKubernetesTools, kubernetesToolDescriptions, requiresApproval } from "./kubernetes-tools";

const preferences = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

const LOG_PATH = "/api/v1/namespaces/default/pods/web-1/log";

const build = (fake = createFakeKubeJsonApi()) => {
  installFakeClusters({ "cluster-a": fake });
  disposeKubeClient("cluster-a");
  const tools = buildKubernetesTools({
    client: getKubeClient("cluster-a"),
    appContext: {
      extension: { name: "ai", version: "1.0.0" },
      namespaces: { listed: ["default", "flux"], selected: ["flux"] },
    },
    registry: new ProcessRegistry(),
  });
  // Runs a tool as the AI SDK does.
  const call = (name: string, input: unknown, abortSignal?: AbortSignal): Promise<string> =>
    tools[name]?.execute?.(input as never, { toolCallId: "call-1", messages: [], abortSignal } as never);
  return { fake, tools, call };
};

beforeEach(() => {
  PreferencesStore.resetInstance();
});

describe("buildKubernetesTools", () => {
  it("has every tool that the chat lists", () => {
    const { tools } = build();

    expect(Object.keys(tools).toSorted()).toEqual(
      kubernetesToolDescriptions()
        .map(({ name }) => name)
        .toSorted(),
    );
  });

  it("sends a manifest to the cluster as the model wrote it", async () => {
    const { fake, call } = build();
    const manifest = {
      apiVersion: "apps/v1",
      kind: "Deployment",
      metadata: { name: "web", namespace: "default", resourceVersion: "7", labels: { app: "web" } },
      spec: {
        strategy: { type: "Recreate" },
        template: { spec: { containers: [{ name: "web", image: "web:1", env: [{ name: "A", value: "1" }] }] } },
      },
    };

    await call("freelens_update_resource", { manifest });

    expect(fake.actions().find(({ method }) => method === "put")?.data).toEqual(manifest);
  });

  it("shows the data of a ConfigMap, and of a Secret the names of the keys only", async () => {
    const { call } = build(
      createFakeKubeJsonApi({
        "/api/v1/namespaces/default/configmaps/web": {
          apiVersion: "v1",
          kind: "ConfigMap",
          metadata: { name: "web", namespace: "default" },
          data: { mode: "fast" },
        },
        "/api/v1/namespaces/default/secrets/web": {
          apiVersion: "v1",
          kind: "Secret",
          metadata: { name: "web", namespace: "default" },
          data: { password: "aHVudGVyMg==" },
        },
      }),
    );
    const ref = { apiVersion: "v1", namespace: "default", name: "web" };

    expect(await call("freelens_resources", { ...ref, kind: "ConfigMap" })).toContain("mode: fast");
    const secret = await call("freelens_resources", { ...ref, kind: "Secret" });
    expect(secret).toContain("password");
    expect(secret).not.toContain("aHVudGVyMg==");
    expect(secret).not.toContain("hunter2");
  });

  it("reads the number of log lines of the preferences", async () => {
    const { fake, call } = build(createFakeKubeJsonApi({}, { logs: { [LOG_PATH]: { status: 200, text: "ready" } } }));
    preferences().podLogsTailLines = 25;

    expect(await call("freelens_pod_logs", { namespace: "default", name: "web-1" })).toContain("ready");

    expect(fake.actions().at(-1)?.query).toMatchObject({ tailLines: "25" });
  });

  it("tells the namespaces that the user has selected", async () => {
    const { call } = build();

    expect(await call("freelens_app_info", {})).toContain("namespaces selected in the filter: flux");
  });

  it("starts nothing once the run is aborted", async () => {
    const { fake, call } = build();

    await expect(
      call("freelens_delete_pod", { namespace: "default", name: "web-1", mode: "evict" }, AbortSignal.abort()),
    ).rejects.toThrow("cancelled");
    expect(fake.requests).toEqual([]);
  });
});

describe("requiresApproval", () => {
  const kubectl = (...args: string[]) => requiresApproval("freelens_kubectl", { args });
  const helm = (...args: string[]) => requiresApproval("freelens_helm", { args });

  it.each([
    "freelens_create_resource",
    "freelens_update_resource",
    "freelens_patch_resource",
    "freelens_delete_resource",
    "freelens_delete_pod",
    "freelens_rollout_restart",
    "a_tool_nobody_knows",
  ])("asks before %s", (toolName) => {
    expect(requiresApproval(toolName, {})).toBe(true);
  });

  it("does not ask before a read", () => {
    expect(requiresApproval("freelens_resources", { apiVersion: "v1", kind: "Secret", name: "web" })).toBe(false);
    expect(kubectl("get", "pods", "-A")).toBe(false);
    expect(helm("list", "-A")).toBe(false);
  });

  it("asks before a kubectl or helm call that is not known to only read", () => {
    preferences().secretsRequireApproval = false;
    preferences().podLogsRequireApproval = false;

    expect(kubectl("delete", "pod", "web-1")).toBe(true);
    expect(kubectl("exec", "web-1", "--", "env")).toBe(true);
    expect(kubectl("get", "--raw", "/api")).toBe(true);
    expect(helm("upgrade", "web", "repo/web")).toBe(true);
    expect(requiresApproval("freelens_kubectl", {})).toBe(true);
  });

  it("asks before the values of a Secret are read, unless the preferences turn it off", () => {
    expect(requiresApproval("freelens_secret_values", {})).toBe(true);
    expect(kubectl("get", "secret", "web", "-o", "yaml")).toBe(true);

    preferences().secretsRequireApproval = false;

    expect(requiresApproval("freelens_secret_values", {})).toBe(false);
    expect(kubectl("get", "secret", "web", "-o", "yaml")).toBe(false);
    // A change of a Secret is still a change.
    expect(kubectl("patch", "secret", "web", "-p", "{}", "-o", "yaml")).toBe(true);
  });

  it("asks before pod logs are read, also with kubectl, unless the preferences turn it off", () => {
    expect(requiresApproval("freelens_pod_logs", {})).toBe(true);
    expect(kubectl("logs", "web-1")).toBe(true);

    preferences().podLogsRequireApproval = false;

    expect(requiresApproval("freelens_pod_logs", {})).toBe(false);
    expect(kubectl("logs", "web-1")).toBe(false);
  });
});

describe("automaticModes", () => {
  const kubectl = (...args: string[]) => automaticModes("freelens_kubectl", { args });

  it.each(["freelens_create_resource", "freelens_update_resource", "freelens_patch_resource"])(
    "runs %s unasked in every mode but Manual",
    (toolName) => {
      expect(automaticModes(toolName, {})).toEqual(["acceptEdits", "auto", "yolo"]);
    },
  );

  it("runs a change that is no edit and destroys nothing in Auto", () => {
    expect(automaticModes("freelens_rollout_restart", {})).toEqual(["auto", "yolo"]);
    expect(automaticModes("freelens_delete_pod", { mode: "evict" })).toEqual(["auto", "yolo"]);
    expect(kubectl("scale", "deployment/web", "--replicas=2")).toEqual(["auto", "yolo"]);
  });

  it("runs a destructive call, and one it does not know, in YOLO only", () => {
    expect(automaticModes("freelens_delete_resource", {})).toEqual(["yolo"]);
    expect(automaticModes("freelens_helm", { args: ["uninstall", "web"] })).toEqual(["yolo"]);
    // A pod named "logs", not a read of logs.
    expect(kubectl("delete", "pod", "logs")).toEqual(["yolo"]);
    expect(automaticModes("freelens_kubectl", {})).toEqual(["yolo"]);
    expect(automaticModes("a_tool_nobody_knows", {})).toEqual(["yolo"]);
  });

  it("reads the values of a Secret in YOLO only, and pod logs in every mode but Manual", () => {
    expect(automaticModes("freelens_secret_values", {})).toEqual(["yolo"]);
    expect(kubectl("get", "secret", "web", "-o", "yaml")).toEqual(["yolo"]);
    expect(automaticModes("freelens_pod_logs", {})).toEqual(["acceptEdits", "auto", "yolo"]);
    expect(kubectl("logs", "web-1")).toEqual(["acceptEdits", "auto", "yolo"]);
  });
});
