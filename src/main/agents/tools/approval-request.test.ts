import { disposeKubeClient, getKubeClient } from "@freelensapp/agent-tools";
import { describe, expect, it } from "vitest";
import { createFakeKubeJsonApi, installFakeClusters } from "../../../../test/kube-json-api";
import { describeToolCall } from "./approval-request";

const base64 = (text: string) => Buffer.from(text).toString("base64");

const describeCall = (toolName: string, input: Record<string, unknown>, objects: Record<string, unknown> = {}) => {
  installFakeClusters({ "cluster-a": createFakeKubeJsonApi(objects) });
  disposeKubeClient("cluster-a");
  return describeToolCall(toolName, input, getKubeClient("cluster-a"));
};

const SECRET = {
  "/api/v1/namespaces/default/secrets/web": {
    apiVersion: "v1",
    kind: "Secret",
    metadata: { name: "web", namespace: "default", managedFields: [{ manager: "kubectl" }] },
    data: { password: base64("hunter2"), user: base64("admin") },
  },
};

describe("describeToolCall", () => {
  it("shows what a patch applies to, and the whole object as a backup", async () => {
    const request = await describeCall(
      "freelens_patch_resource",
      { apiVersion: "v1", kind: "ConfigMap", namespace: "default", name: "web", patch: { data: { mode: "slow" } } },
      {
        "/api/v1/namespaces/default/configmaps/web": {
          apiVersion: "v1",
          kind: "ConfigMap",
          metadata: { name: "web", namespace: "default", managedFields: [{ manager: "kubectl" }] },
          data: { mode: "fast" },
        },
      },
    );

    expect(request.actionTitle).toBe("PATCH CONFIGMAP");
    expect(request.proposedYaml).toContain("name: web");
    expect(request.proposedYaml).toContain("mode: slow");
    expect(request.hidesSecret).toBeUndefined();
    // The result of a patch is known to the API server only.
    expect(request.diff).toBeUndefined();
    expect(request.currentYaml).toContain("mode: fast");
    expect(request.currentYaml).not.toContain("managedFields");
  });

  it("shows what an update changes and removes, without the fields the server keeps", async () => {
    const live = {
      apiVersion: "apps/v1",
      kind: "Deployment",
      metadata: {
        name: "web",
        namespace: "default",
        uid: "0b9c",
        resourceVersion: "7",
        annotations: { owner: "team-a" },
      },
      spec: { replicas: 1, paused: false },
      status: { readyReplicas: 1 },
    };
    const manifest = {
      kind: "Deployment",
      apiVersion: "apps/v1",
      spec: { paused: false, replicas: 2 },
      metadata: { namespace: "default", name: "web" },
    };
    const request = await describeCall(
      "freelens_update_resource",
      { manifest },
      { "/apis/apps/v1/namespaces/default/deployments/web": live },
    );

    const changes = request.diff?.split("\n").filter((line) => /^[-+](?![-+])/.test(line));
    expect(changes).toEqual(["-  annotations:", "-    owner: team-a", "-  replicas: 1", "+  replicas: 2"]);
    expect(request.diff).toMatch(/^--- current\n\+\+\+ proposed\n@@ /);
    expect(request.currentYaml).toContain("readyReplicas: 1");
  });

  it("asks without a backup when the object cannot be read", async () => {
    const request = await describeCall("freelens_delete_resource", { apiVersion: "v1", kind: "Pod", name: "gone" });

    expect(request.actionTitle).toBe("DELETE POD (delete)");
    expect(request.currentYaml).toBeUndefined();
  });

  it("shows the command line of kubectl and helm", async () => {
    const request = await describeCall("freelens_kubectl", {
      args: ["rollout", "undo", "deployment/web", "-n", "a b"],
    });

    expect(request.actionTitle).toBe("RUN KUBECTL");
    expect(request.proposedYaml).toBe("kubectl rollout undo deployment/web -n 'a b'\n");
  });

  it("shows which values of a Secret change, and none of the values", async () => {
    const request = await describeCall(
      "freelens_patch_resource",
      {
        apiVersion: "v1",
        kind: "Secret",
        namespace: "default",
        name: "web",
        patch: { stringData: { password: "correct horse", user: "admin", token: "t0ken" }, data: { old: null } },
      },
      SECRET,
    );

    expect(request.proposedYaml).toMatch(/password: .*\(changed\)/);
    expect(request.proposedYaml).toMatch(/token: .*\(new\)/);
    expect(request.proposedYaml).toMatch(/user: "?\*+"?\n/);
    expect(request.proposedYaml).toContain("old: null");
    expect(request.hidesSecret).toBe(true);
    expect(request.currentYaml).toContain("password");
    const shown = JSON.stringify(request);
    for (const value of ["hunter2", "admin", "correct horse", "t0ken"]) {
      expect(shown).not.toContain(value);
      expect(shown).not.toContain(base64(value));
    }
  });

  it("hides the values that a kubectl command writes to a Secret", async () => {
    const request = await describeCall("freelens_kubectl", {
      args: ["create", "secret", "generic", "web", "--from-literal=password=hunter2"],
    });

    expect(request.proposedYaml).toContain("password=");
    expect(JSON.stringify(request)).not.toContain("hunter2");
  });
});
