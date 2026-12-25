// @vitest-environment jsdom

import { Common, type Renderer } from "@freelensapp/extensions";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { secretStore } from "../../../../test/freelens-extensions";
import { AIProviders, PROVIDERS } from "../../../common/provider/ai-models";
import { PreferencesStore } from "../../../common/store";
import { ApiKeyField } from "./api-key-field";

const { OPEN_AI, ANTHROPIC, GOOGLE } = AIProviders;
const OPENAI_KEY_CREDENTIAL = PROVIDERS[OPEN_AI].credential;

const store = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

let extension: Renderer.LensExtension;
let credentials: Common.ExtensionCredentials;

const input = () => screen.getByPlaceholderText<HTMLInputElement>("Put here your OpenAI API key");
const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save API key" });

const renderField = (provider = OPEN_AI) =>
  render(
    <StrictMode>
      <ApiKeyField extension={extension} provider={provider} />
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
    expect(store().toJSON().savedKeys).toEqual([OPEN_AI]);
    expect(JSON.stringify(store().toJSON())).not.toContain("sk-typed");
  });

  it("removes the saved key, and one that main could not move", async () => {
    await credentials.set(OPENAI_KEY_CREDENTIAL, "saved-key");
    store().savedKeys = [ANTHROPIC, OPEN_AI];
    store().openAIKey = "clear-text-key";
    renderField();

    fireEvent.click(screen.getByRole("button", { name: "Remove API key" }));

    await screen.findByText(/No API key is saved/);
    expect(await credentials.keys()).toEqual([]);
    expect(store().toJSON()).toMatchObject({ openAIKey: "", savedKeys: [ANTHROPIC] });
  });

  it("saves the key of each provider on its own", async () => {
    store().savedKeys = [OPEN_AI];
    store().openAIKey = "clear-text-key";
    renderField(ANTHROPIC);

    fireEvent.change(screen.getByPlaceholderText("Put here your Anthropic API key"), { target: { value: "sk-ant" } });
    fireEvent.click(saveButton());

    await screen.findByText(/An API key is saved/);
    expect(await credentials.keys()).toEqual([PROVIDERS[ANTHROPIC].credential]);
    expect(store().toJSON()).toMatchObject({ savedKeys: [OPEN_AI, ANTHROPIC], openAIKey: "clear-text-key" });
  });

  it("keeps what was typed and says why when the key cannot be saved", async () => {
    vi.mocked(credentials.set).mockRejectedValueOnce(new Error("Could not encrypt a credential"));
    renderField();

    fireEvent.change(input(), { target: { value: "sk-typed" } });
    fireEvent.click(saveButton());

    await screen.findByText("Could not save the API key: Could not encrypt a credential");
    expect(input().value).toBe("sk-typed");
    expect(store().toJSON().savedKeys).toEqual([]);
  });

  it("offers no field without a secret store, and points to OPENAI_API_KEY", async () => {
    secretStore.available = false;
    renderField();

    await waitFor(() => expect(screen.queryByPlaceholderText("Put here your OpenAI API key")).toBeNull());
    expect(screen.getByText(/no secret store to encrypt the key with/).textContent).toContain("OPENAI_API_KEY");
  });

  it("says that the key of the environment is the one in use", async () => {
    store().environmentKeys = { [GOOGLE]: "GOOGLE_API_KEY" };
    renderField(GOOGLE);

    expect(screen.getByText(/is used instead of a key saved here/).textContent).toContain("GOOGLE_API_KEY");
    await waitFor(() => expect(credentials.isAvailable).toHaveBeenCalled());
  });
});
