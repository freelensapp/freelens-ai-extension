// @vitest-environment jsdom

import { Renderer } from "@freelensapp/extensions";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatSessionStore, PreferencesStore } from "../../../common/store";
import { ApplicationContextProvider } from "../../context/application-context";
import { PermissionModeSelect } from "./permission-mode-select";

const preferences = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();
const sessions = () => ChatSessionStore.getInstanceOrCreate<ChatSessionStore>();

const renderSelect = () =>
  render(
    <ApplicationContextProvider extension={{} as Renderer.LensExtension}>
      <PermissionModeSelect />
    </ApplicationContextProvider>,
  );

const select = () => screen.getByRole("combobox", { name: "Permission mode" }) as HTMLSelectElement;
const options = () => [...select().options].map(({ value }) => value);
const pick = (value: string) => fireEvent.change(select(), { target: { value } });

beforeEach(() => {
  vi.mocked(Renderer.Catalog.getActiveCluster).mockReturnValue({ id: "cluster-a" } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  PreferencesStore.resetInstance();
  ChatSessionStore.resetInstance();
});

describe("PermissionModeSelect", () => {
  it("starts in Manual and offers YOLO only while the preferences allow it", () => {
    renderSelect();

    expect(select().value).toBe("manual");
    expect(options()).toEqual(["manual", "acceptEdits", "auto"]);

    act(() => {
      preferences().yoloModeEnabled = true;
    });

    expect(options()).toEqual(["manual", "acceptEdits", "auto", "yolo"]);
  });

  it("saves Accept edits for the cluster, and Auto for this start of Freelens only", () => {
    renderSelect();

    pick("acceptEdits");
    expect(select().value).toBe("acceptEdits");
    expect(sessions().toJSON().sessions["cluster-a"]?.permissionMode).toBe("acceptEdits");
    expect(sessions().getPermissionMode("cluster-b")).toBe("manual");

    pick("auto");
    expect(select().value).toBe("auto");
    expect(sessions().toJSON().sessions["cluster-a"]?.permissionMode).toBe("manual");
    expect(JSON.stringify(preferences().toJSON())).not.toContain("temporaryMode");
  });

  it("goes back to Manual for good when the preferences stop offering YOLO", () => {
    preferences().yoloModeEnabled = true;
    renderSelect();
    pick("yolo");

    const saved = preferences().toJSON();
    act(() => preferences().fromStore({ ...saved, yoloModeEnabled: false }));
    expect(select().value).toBe("manual");

    act(() => preferences().fromStore({ ...saved, yoloModeEnabled: true }));
    expect(select().value).toBe("manual");
  });
});
