import { describe, expect, it } from "vitest";
import { describeCall, describeResult, HIDDEN_RESULT, MAX_RESULT_LENGTH } from "./tool-display";

const SECRET = {
  apiVersion: "v1",
  kind: "Secret",
  metadata: { name: "db", namespace: "prod" },
  stringData: { password: "hunter2" },
};

describe("describeCall", () => {
  it.each([
    ["freelens_resources", { kind: "Pod" }, "Pod"],
    ["freelens_resources", { kind: "Pod", namespace: "default", name: "web" }, "Pod default/web"],
    ["freelens_create_resource", { manifest: SECRET }, "Secret prod/db"],
    ["freelens_kubectl", { args: ["get", "pods", "-A"] }, "get pods -A"],
    ["freelens_cluster_version", {}, ""],
    ["some_mcp_tool", "not an object", ""],
  ])("tells what a call of %s is about", (toolName, input, summary) => {
    expect(describeCall(toolName, input).summary).toBe(summary);
  });

  it("masks the values of a Secret, in the command line too", () => {
    const manifest = describeCall("freelens_create_resource", { manifest: SECRET });
    const command = describeCall("freelens_kubectl", {
      args: ["create", "secret", "generic", "db", "--from-literal=password=hunter2"],
    });

    expect(manifest.input).toContain("password:");
    expect(command.summary).toContain("--from-literal=password=");
    expect(JSON.stringify([manifest, command])).not.toContain("hunter2");
  });
});

describe("describeResult", () => {
  it("hides the values of a Secret that a call read", () => {
    const hidden = { outcome: "success", result: HIDDEN_RESULT };

    expect(describeResult("freelens_secret_values", { name: "db" }, "password: hunter2")).toEqual(hidden);
    expect(describeResult("freelens_kubectl", { args: ["get", "secret", "db", "-o", "yaml"] }, "hunter2")).toEqual(
      hidden,
    );
  });

  it("keeps the start of a long result", () => {
    const { result } = describeResult("freelens_pod_logs", {}, "x".repeat(MAX_RESULT_LENGTH + 5));

    expect(result).toBe(`${"x".repeat(MAX_RESULT_LENGTH)}\n... (5 more characters)`);
  });

  it("reads the text of an MCP result, and its failure", () => {
    const content = [{ type: "text", text: "no such pod" }, { type: "image" }];

    expect(describeResult("pods_get", {}, { content, isError: true })).toEqual({
      outcome: "error",
      result: "no such pod\n(image content)",
    });
    expect(describeResult("pods_get", {}, { pods: 2 })).toEqual({ outcome: "success", result: "pods: 2" });
  });
});
