// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessageType } from "../../../common/objects/message-type";
import { ApprovalCard } from "./approval-card";

import type { MessageObject } from "../../../common/objects/message-object";

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  // React reports a list child without a key on the console.
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  expect(consoleError).not.toHaveBeenCalled();
  cleanup();
  vi.restoreAllMocks();
});

const request = (overrides: Partial<MessageObject> = {}): MessageObject => ({
  messageId: "message-1",
  type: MessageType.INTERRUPT,
  text: "",
  sent: false,
  action: "UPDATE DEPLOYMENT",
  actionDetails: "kind: Deployment\nname: web",
  approved: null,
  approvalId: "approval-1",
  ...overrides,
});

describe("ApprovalCard", () => {
  it("answers with the button picked", () => {
    const onAnswer = vi.fn();
    render(<ApprovalCard request={request()} onAnswer={onAnswer} />);

    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    expect(onAnswer.mock.calls).toEqual([[false], [true]]);
  });

  it("shows the diff in place of the whole resource, and the current one as a backup", () => {
    const diff = "--- current\n+++ proposed\n@@ -1 +1 @@\n-replicas: 1\n+replicas: 2\n";
    render(<ApprovalCard request={request({ diff, resources: "replicas: 1" })} onAnswer={vi.fn()} />);

    expect(screen.getByText("+replicas: 2").className).toContain("added");
    expect(screen.getByText("-replicas: 1").className).toContain("removed");
    expect(screen.getByText("--- current").className).toBe("");
    expect(screen.queryByText(/name: web/)).toBeNull();
    expect(screen.getByText("Current resource (backup)")).toBeDefined();
  });

  it("tells that the values of a Secret are hidden", () => {
    render(<ApprovalCard request={request({ hidesSecret: true, resources: "kind: Secret" })} onAnswer={vi.fn()} />);

    expect(screen.getByText(/values of the Secret are hidden/)).toBeDefined();
    expect(screen.getByText("Current resource (without the values)")).toBeDefined();
  });

  it.each([
    ["Approved", { approved: true }],
    ["Denied", { approved: false }],
    ["Auto-approved", { approved: true, automatic: true }],
  ])("folds a decided request to a line: %s", (label, decision) => {
    render(<ApprovalCard request={request(decision)} onAnswer={vi.fn()} />);

    expect(screen.getByText(label)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByText(/name: web/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /UPDATE DEPLOYMENT/ }));

    expect(screen.getByText(/name: web/)).toBeDefined();
  });

  it("shows the Markdown of a request that an earlier version stored", () => {
    render(
      <ApprovalCard
        request={request({ actionDetails: undefined, text: "The agent wants to use **pods_list**" })}
        onAnswer={vi.fn()}
      />,
    );

    expect(screen.getByText("pods_list")).toBeDefined();
  });
});
