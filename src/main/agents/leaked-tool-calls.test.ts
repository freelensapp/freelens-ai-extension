import { describe, expect, it } from "vitest";
import { buildUnsupportedToolCallMessage, containsLeakedToolCallMarkup, parseDsmlToolCalls } from "./leaked-tool-calls";

describe("containsLeakedToolCallMarkup", () => {
  it("detects leaked DSML tool_calls markup", () => {
    const content =
      'OK, I\'m getting Kustomization directly.<｜｜DSML｜｜tool_calls> <｜｜DSML｜｜invoke name="freelens_resources"> ' +
      '<｜｜DSML｜｜parameter name="kind" string="true">Kustomization</｜｜DSML｜｜parameter> </｜｜DSML｜｜invoke> </｜｜DSML｜｜tool_calls>';
    expect(containsLeakedToolCallMarkup(content)).toBe(true);
  });

  it("detects DeepSeek native tool-call tokens", () => {
    expect(containsLeakedToolCallMarkup("<｜tool▁calls▁begin｜>")).toBe(true);
  });

  it("detects leaked markup inside array content parts", () => {
    const content = [
      { type: "text", text: "Sure, let me look that up. " },
      { type: "text", text: '<｜｜DSML｜｜invoke name="freelens_resources">' },
    ];
    expect(containsLeakedToolCallMarkup(content)).toBe(true);
  });

  it("returns false for normal assistant text", () => {
    expect(containsLeakedToolCallMarkup("The pod uses the image nginx:1.27.")).toBe(false);
  });

  it("returns false for empty content", () => {
    expect(containsLeakedToolCallMarkup("")).toBe(false);
    expect(containsLeakedToolCallMarkup([])).toBe(false);
  });

  it("does not flag the literal word DSML in prose", () => {
    expect(containsLeakedToolCallMarkup("DSML stands for domain-specific markup language.")).toBe(false);
  });
});

describe("parseDsmlToolCalls", () => {
  it("parses a single DSML tool call with a string parameter", () => {
    const content =
      'OK, listing them.<｜｜DSML｜｜tool_calls> <｜｜DSML｜｜invoke name="freelens_resources"> ' +
      '<｜｜DSML｜｜parameter name="kind" string="true">Kustomization</｜｜DSML｜｜parameter> ' +
      "</｜｜DSML｜｜invoke> </｜｜DSML｜｜tool_calls>";
    const { cleanedText, toolCalls } = parseDsmlToolCalls(content);

    expect(cleanedText).toBe("OK, listing them.");
    expect(toolCalls).toEqual([{ name: "freelens_resources", args: { kind: "Kustomization" } }]);
  });

  it("parses non-string parameters as JSON (objects, numbers)", () => {
    const content =
      '<｜｜DSML｜｜invoke name="freelens_update_resource">' +
      '<｜｜DSML｜｜parameter name="name" string="true">my-app</｜｜DSML｜｜parameter>' +
      '<｜｜DSML｜｜parameter name="replicas">3</｜｜DSML｜｜parameter>' +
      '<｜｜DSML｜｜parameter name="data">{"spec":{"replicas":3}}</｜｜DSML｜｜parameter>' +
      "</｜｜DSML｜｜invoke>";
    const { toolCalls } = parseDsmlToolCalls(content);

    expect(toolCalls).toHaveLength(1);
    expect(toolCalls[0]).toMatchObject({
      name: "freelens_update_resource",
      args: { name: "my-app", replicas: 3, data: { spec: { replicas: 3 } } },
    });
  });

  it("parses multiple invoke blocks", () => {
    const content =
      '<｜｜DSML｜｜tool_calls><｜｜DSML｜｜invoke name="freelens_cluster_version"></｜｜DSML｜｜invoke>' +
      '<｜｜DSML｜｜invoke name="freelens_resources">' +
      '<｜｜DSML｜｜parameter name="kind" string="true">Pod</｜｜DSML｜｜parameter>' +
      "</｜｜DSML｜｜invoke></｜｜DSML｜｜tool_calls>";
    const { cleanedText, toolCalls } = parseDsmlToolCalls(content);

    expect(cleanedText).toBe("");
    expect(toolCalls.map((c) => c.name)).toEqual(["freelens_cluster_version", "freelens_resources"]);
    expect(toolCalls[0].args).toEqual({});
    expect(toolCalls[1].args).toEqual({ kind: "Pod" });
  });

  it("returns no tool calls for plain text", () => {
    const { cleanedText, toolCalls } = parseDsmlToolCalls("The pod uses nginx:1.27.");
    expect(toolCalls).toEqual([]);
    expect(cleanedText).toBe("The pod uses nginx:1.27.");
  });

  it("returns no tool calls for the native token format (not recoverable)", () => {
    const { toolCalls } = parseDsmlToolCalls("<｜tool▁calls▁begin｜>");
    expect(toolCalls).toEqual([]);
  });
});

describe("buildUnsupportedToolCallMessage", () => {
  it("names a single unsupported tool", () => {
    const message = buildUnsupportedToolCallMessage(["runCommand"]);
    expect(message).toContain("an unsupported tool");
    expect(message).toContain("`runCommand`");
    expect(message).toContain("Running shell commands is not supported");
  });

  it("names multiple unsupported tools", () => {
    const message = buildUnsupportedToolCallMessage(["runCommand", "execShell"]);
    expect(message).toContain("unsupported tools");
    expect(message).toContain("`runCommand`, `execShell`");
  });
});
