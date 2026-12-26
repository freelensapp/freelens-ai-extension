// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AskDialog } from "./ask-dialog";
import { askDialog, pendingPrompt } from "./ask-state";

const pod = { object: { kind: "Pod", namespace: "default", name: "web" } };

describe("AskDialog", () => {
  afterEach(() => {
    cleanup();
    askDialog.close();
    pendingPrompt.take();
  });

  async function open() {
    const navigate = vi.fn();
    render(<AskDialog navigate={navigate} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => askDialog.open(pod));
    return navigate;
  }

  it("hands over the prompt that the preview shows, and opens the chat", async () => {
    const navigate = await open();
    fireEvent.click(screen.getByText("Why is it crashing?"));
    fireEvent.click(screen.getByLabelText(/^Pod logs/));
    fireEvent.click(screen.getByText("Last 24 hours"));
    fireEvent.click(screen.getByText("Preview prompt"));
    const preview = screen.getByRole("group", { name: "Prompt preview" }).querySelector("pre")?.textContent;
    expect(preview).toContain("Why is `Pod default/web` crashing");
    expect(preview).toContain("(last 24 hours)");
    expect(preview).not.toContain("logs");
    expect(pendingPrompt.value).toBeUndefined();

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Ask AI" })));
    expect(pendingPrompt.take()).toBe(preview);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sends nothing on Cancel, and needs a question", async () => {
    const navigate = await open();
    const ask = screen.getByRole<HTMLButtonElement>("button", { name: "Ask AI" });
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: " " } });
    expect(ask.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "Is it fine?" } });
    expect(ask.disabled).toBe(false);

    await act(async () => fireEvent.click(screen.getByText("Cancel")));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pendingPrompt.value).toBeUndefined();
    expect(navigate).not.toHaveBeenCalled();
  });
});
