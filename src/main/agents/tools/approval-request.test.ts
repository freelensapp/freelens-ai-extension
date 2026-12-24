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

    expect(request.actionToApprove).toEqual({ action: "PATCH CONFIGMAP" });
    expect(request.actionString).toContain("name: web");
    expect(request.actionString).toContain("mode: slow");
    expect(request.actionString).not.toContain("hidden");
    expect(request.resourcesString).toContain("mode: fast");
    expect(request.resourcesString).not.toContain("managedFields");
  });

  it("asks without a backup when the object cannot be read", async () => {
    const request = await describeCall("freelens_delete_resource", { apiVersion: "v1", kind: "Pod", name: "gone" });

    expect(request.actionToApprove).toEqual({ action: "DELETE POD (delete)" });
    expect(request.resourcesString).toBeUndefined();
  });

  it("shows the command line of kubectl and helm", async () => {
    const request = await describeCall("freelens_kubectl", {
      args: ["rollout", "undo", "deployment/web", "-n", "a b"],
    });

    expect(request.actionToApprove).toEqual({ action: "RUN KUBECTL" });
    expect(request.actionString).toBe("kubectl rollout undo deployment/web -n 'a b'\n");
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

    expect(request.actionString).toMatch(/password: .*\(changed\)/);
    expect(request.actionString).toMatch(/token: .*\(new\)/);
    expect(request.actionString).toMatch(/user: "?\*+"?\n/);
    expect(request.actionString).toContain("old: null");
    expect(request.actionString).toContain("hidden");
    expect(request.resourcesString).toContain("password");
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

    expect(request.actionString).toContain("password=");
    expect(JSON.stringify(request)).not.toContain("hunter2");
  });
});
