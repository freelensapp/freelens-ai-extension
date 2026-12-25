// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToolLine } from "./tool-line";

import type { ToolCall } from "../../../common/objects/message-object";

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  expect(consoleError).not.toHaveBeenCalled();
  cleanup();
  vi.restoreAllMocks();
});

const call = (overrides: Partial<ToolCall> = {}): ToolCall => ({
  callId: "call-1",
  toolName: "freelens_resources",
  summary: "Pod default/web",
  input: "kind: Pod",
  ...overrides,
});

const state = () => screen.getByRole("img").getAttribute("aria-label");

describe("ToolLine", () => {
  it("unfolds to the input and the result", () => {
    render(<ToolLine call={call({ outcome: "success", result: "phase: Running" })} active={false} />);

    expect(screen.getByRole("button").textContent).toContain("Read resourcesPod default/web");
    expect(screen.queryByText("kind: Pod")).toBeNull();

    fireEvent.click(screen.getByRole("button", { expanded: false }));

    expect(screen.getByText("freelens_resources")).toBeDefined();
    expect(screen.getByText("kind: Pod")).toBeDefined();
    expect(screen.getByText("phase: Running")).toBeDefined();
  });

  it("tells how the call ended, and takes one without an end for stopped once nothing runs", () => {
    const { rerender } = render(<ToolLine call={call()} active />);
    expect(state()).toBe("Running");

    rerender(<ToolLine call={call()} active={false} />);
    expect(state()).toBe("Stopped");

    rerender(<ToolLine call={call({ outcome: "error", result: "not found" })} active={false} />);
    expect(state()).toBe("Failed");

    rerender(<ToolLine call={call({ outcome: "denied", result: "" })} active={false} />);
    expect(state()).toBe("Denied");
  });

  it("shows no result of a denied call, which never ran", () => {
    render(<ToolLine call={call({ outcome: "denied", result: "" })} active={false} />);

    fireEvent.click(screen.getByRole("button", { expanded: false }));

    expect(screen.getByText("Input")).toBeDefined();
    expect(screen.queryByText("Result")).toBeNull();
  });

  it("shows a tool of an MCP server by its own name", () => {
    render(<ToolLine call={call({ toolName: "pods_list", summary: "" })} active />);

    expect(screen.getByText("pods_list")).toBeDefined();
  });
});
