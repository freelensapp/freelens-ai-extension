// @vitest-environment jsdom

import { Common, type Renderer } from "@freelensapp/extensions";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { secretStore } from "../../../../test/freelens-extensions";
import { OPENAI_KEY_CREDENTIAL } from "../../../common/provider/openai-key";
import { PreferencesStore } from "../../../common/store";
import { ApiKeyField } from "./api-key-field";

const store = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

let extension: Renderer.LensExtension;
let credentials: Common.ExtensionCredentials;

const input = () => screen.getByPlaceholderText<HTMLInputElement>("Put here your OpenAI API key");
const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save API key" });

const renderField = () =>
  render(
    <StrictMode>
      <ApiKeyField extension={extension} />
    </StrictMode>,
  );

beforeEach(() => {
  extension = {} as Renderer.LensExtension;
  credentials = Common.Credentials.forExtension(extension);
});

afterEach(() => {
  cleanup();
  secretStore.available = true;
  PreferencesStore.resetInstance();
});

describe("ApiKeyField", () => {
  it("saves the key in the credentials, and only the fact in the store", async () => {
    renderField();
    expect(saveButton().disabled).toBe(true);

    fireEvent.change(input(), { target: { value: " sk-typed " } });
    fireEvent.click(saveButton());

    await screen.findByText(/An API key is saved/);
    expect(await credentials.get(OPENAI_KEY_CREDENTIAL)).toBe("sk-typed");
    expect(input().value).toBe("");
    expect(store().openAIKeySaved).toBe(true);
    expect(JSON.stringify(store().toJSON())).not.toContain("sk-typed");
  });

  it("removes the saved key, and one that main could not move", async () => {
    await credentials.set(OPENAI_KEY_CREDENTIAL, "saved-key");
    store().openAIKeySaved = true;
    store().openAIKey = "clear-text-key";
    renderField();

    fireEvent.click(screen.getByRole("button", { name: "Remove API key" }));

    await screen.findByText(/No API key is saved/);
    expect(await credentials.keys()).toEqual([]);
    expect(store().toJSON()).toMatchObject({ openAIKey: "", openAIKeySaved: false });
  });

  it("keeps what was typed and says why when the key cannot be saved", async () => {
    vi.mocked(credentials.set).mockRejectedValueOnce(new Error("Could not encrypt a credential"));
    renderField();

    fireEvent.change(input(), { target: { value: "sk-typed" } });
    fireEvent.click(saveButton());

    await screen.findByText("Could not save the API key: Could not encrypt a credential");
    expect(input().value).toBe("sk-typed");
    expect(store().openAIKeySaved).toBe(false);
  });

  it("offers no field without a secret store, and points to OPENAI_API_KEY", async () => {
    secretStore.available = false;
    renderField();

    await waitFor(() => expect(screen.queryByPlaceholderText("Put here your OpenAI API key")).toBeNull());
    expect(screen.getByText(/no secret store to encrypt the key with/).textContent).toContain("OPENAI_API_KEY");
  });

  it("says that the key of the environment is the one in use", async () => {
    store().openAIKeyFromEnvironment = true;
    renderField();

    expect(screen.getByText(/is used instead of a key saved here/)).toBeDefined();
    await waitFor(() => expect(credentials.isAvailable).toHaveBeenCalled());
  });
});
