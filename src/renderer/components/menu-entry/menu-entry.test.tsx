// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { askDialog } from "../ask-dialog/ask-state";
import { createMenuEntry, eventTarget, objectTarget } from "./menu-entry";

import type { Renderer } from "@freelensapp/extensions";

const pod = {
  apiVersion: "v1",
  kind: "Pod",
  metadata: { namespace: "default", name: "web" },
} as Renderer.K8sApi.KubeObject;
const event = {
  message: "Back-off restarting failed container",
  reason: "BackOff",
  involvedObject: { apiVersion: "v1", kind: "Pod", namespace: "default", name: "web" },
} as Renderer.K8sApi.KubeEvent;
const object = { apiVersion: "v1", kind: "Pod", namespace: "default", name: "web" };

afterEach(() => {
  cleanup();
  askDialog.close();
});

describe("createMenuEntry", () => {
  it("opens the dialog for the object", () => {
    const MenuEntry = createMenuEntry(objectTarget);
    render(<MenuEntry object={pod} />);

    fireEvent.click(screen.getByText("Ask AI"));

    expect(askDialog.target).toEqual({ object });
  });

  it("asks about the object of an event, and not at all about an event without a message", () => {
    const MenuEntry = createMenuEntry(eventTarget);
    const { rerender } = render(<MenuEntry object={event} />);
    fireEvent.click(screen.getByText("Ask AI"));
    expect(askDialog.target).toEqual({ object, event: { reason: "BackOff", message: event.message } });

    rerender(<MenuEntry object={{ ...event, message: "" } as Renderer.K8sApi.KubeEvent} />);
    expect(screen.queryByText("Ask AI")).toBeNull();
  });
});
