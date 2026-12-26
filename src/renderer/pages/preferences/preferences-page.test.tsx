// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BASE_PROMPT } from "../../../common/agent/base-prompt";
import { AIProviders } from "../../../common/provider/ai-models";
import { PreferencesStore } from "../../../common/store";
import { PreferencesPage } from "./preferences-page";

import type { Renderer } from "@freelensapp/extensions";

const extension = {} as Renderer.LensExtension;

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  PreferencesStore.resetInstance();
});

const store = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

// Types the name of a model into the picker and takes it.
const addByName = (name: string) => {
  fireEvent.change(screen.getByRole("combobox", { name: "Model to add" }), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: `Add "${name.trim()}"` }));
};

// The Select stand-ins in the order of the page: a new model, then the reasoning effort.
const selects = () => screen.getAllByTestId("select");

// The stand-in of the Switch passes its label on as an attribute.
const switchOf = (label: string) =>
  screen.getAllByRole("switch").find((element) => element.getAttribute("label") === label) as HTMLElement;

describe("PreferencesPage", () => {
  it("asks for an approval of a read of Secrets until it is turned off", () => {
    render(<PreferencesPage extension={extension} />);

    expect(store().secretsRequireApproval).toBe(true);
    fireEvent.click(switchOf("Require approval before reading the values of Secrets"));
    expect(store().secretsRequireApproval).toBe(false);
    expect(store().toJSON().secretsRequireApproval).toBe(false);
  });

  it("saves the cost limit of a chat once it is typed in full, and none for what is not an amount", () => {
    render(<PreferencesPage extension={extension} />);
    const limit = screen.getByDisplayValue("5");

    fireEvent.change(limit, { target: { value: "0.5" } });
    expect(store().sessionCostLimit).toBe(5);
    fireEvent.blur(limit);
    expect(store().sessionCostLimit).toBe(0.5);

    fireEvent.change(limit, { target: { value: "" } });
    fireEvent.blur(limit);
    expect(store().sessionCostLimit).toBe(0);
  });

  it("saves the context size, and none for what is no size", () => {
    render(<PreferencesPage extension={extension} />);
    const size = screen.getByPlaceholderText("Not set");

    fireEvent.change(size, { target: { value: "16384" } });
    fireEvent.blur(size);
    expect(store().openAIContextSize).toBe(16384);
    expect(store().toJSON().openAIContextSize).toBe(16384);

    fireEvent.change(size, { target: { value: "" } });
    fireEvent.blur(size);
    expect(store().openAIContextSize).toBe(0);
  });

  it("says that the MCP configuration is saved in clear text", () => {
    render(<PreferencesPage extension={extension} />);

    expect(screen.getByText(/Saved in clear text in the preferences file/)).toBeDefined();
  });

  it("saves a text of several lines once its editor is left", () => {
    render(<PreferencesPage extension={extension} />);
    const rules = screen.getByRole("textbox", { name: "Custom agent rules" });

    fireEvent.focus(rules);
    fireEvent.change(rules, { target: { value: "Be brief." } });
    // As when the search of the editor opens.
    fireEvent.blur(rules, { relatedTarget: rules });
    expect(store().customAgentRules).toBe("");
    fireEvent.blur(rules);
    expect(store().customAgentRules).toBe("Be brief.");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("saves a text whose editor was not left before the page closed", () => {
    const { unmount } = render(<PreferencesPage extension={extension} />);

    fireEvent.change(screen.getByRole("textbox", { name: "MCP JSON Configuration" }), { target: { value: "{}" } });
    unmount();

    expect(store().mcpConfiguration).toBe("{}");
  });

  it("shows the base prompt to edit once it is turned on, and the default again when it is cleared", () => {
    render(<PreferencesPage extension={extension} />);
    const editor = () => screen.queryByRole("textbox", { name: "Base prompt" }) as HTMLTextAreaElement;
    const edit = (value: string) => {
      fireEvent.focus(editor());
      fireEvent.change(editor(), { target: { value } });
      fireEvent.blur(editor());
    };

    expect(editor()).toBeNull();
    fireEvent.click(switchOf("Change the base prompt"));
    expect(store().toJSON().basePromptEnabled).toBe(true);
    expect(editor().value).toBe(DEFAULT_BASE_PROMPT);

    edit("You only read.");
    expect(store().toJSON().basePrompt).toBe("You only read.");

    edit("");
    expect(store().basePrompt).toBe("");
    expect(editor().value).toBe(DEFAULT_BASE_PROMPT);

    // The stored value does not change this time.
    edit(" ");
    expect(editor().value).toBe(DEFAULT_BASE_PROMPT);
  });

  it("sets the reasoning effort from the option picked, and back to the default when cleared", () => {
    render(<PreferencesPage extension={extension} />);

    fireEvent.click(within(selects()[1]).getByRole("button", { name: "High" }));
    expect(store().openAIReasoningEffort).toBe("high");

    fireEvent.click(within(selects()[1]).getByRole("button", { name: "Clear" }));
    expect(store().openAIReasoningEffort).toBe("");
  });

  it("adds and removes the models of the provider that is turned on, and selects the first one", () => {
    const { OPEN_AI, ANTHROPIC } = AIProviders;
    store().models = [{ provider: ANTHROPIC, name: "claude-opus-5-6" }];
    render(<PreferencesPage extension={extension} />);
    expect(screen.queryByText("claude-opus-5-6")).toBeNull();
    expect(store().selection).toBeUndefined();

    addByName(" first ");
    addByName("second");
    expect(store().selection).toEqual({ provider: OPEN_AI, name: "first" });

    fireEvent.click(screen.getAllByRole("button", { name: "Remove model" })[0]);
    expect(store().selection).toEqual({ provider: OPEN_AI, name: "second" });

    fireEvent.click(screen.getByRole("button", { name: "Remove model" }));
    expect(store().selection).toBeUndefined();
    expect(store().toJSON().models).toEqual([{ provider: ANTHROPIC, name: "claude-opus-5-6" }]);
  });

  it("turns off the other providers when one is turned on, and keeps their keys", () => {
    store().savedKeys = [AIProviders.OPEN_AI, AIProviders.ANTHROPIC];
    render(<PreferencesPage extension={extension} />);
    const providerSwitch = (label: string) => screen.getByRole("switch", { name: `Use ${label}` }) as HTMLInputElement;
    const shownKeys = () => screen.getAllByRole("group").map((group) => group.getAttribute("aria-label"));

    expect(shownKeys()).toEqual(["OpenAI API key"]);

    fireEvent.click(providerSwitch("Anthropic"));
    expect(store().toJSON().activeProvider).toBe(AIProviders.ANTHROPIC);
    expect(providerSwitch("OpenAI").checked).toBe(false);
    expect(shownKeys()).toEqual(["Anthropic API key"]);
    addByName("new-claude");
    expect(store().selection).toEqual({ provider: AIProviders.ANTHROPIC, name: "new-claude" });

    fireEvent.click(providerSwitch("Anthropic"));
    expect(store().toJSON().activeProvider).toBeNull();
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByText("Turn on a provider to add its models.")).toBeDefined();
    expect(store().toJSON().savedKeys).toEqual([AIProviders.OPEN_AI, AIProviders.ANTHROPIC]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("saves the base URL of each provider on its own", () => {
    store().activeProvider = AIProviders.ANTHROPIC;
    render(<PreferencesPage extension={extension} />);

    fireEvent.change(screen.getByPlaceholderText("https://api.anthropic.com/v1"), {
      target: { value: "http://litellm.local:4000/v1" },
    });

    expect(store().toJSON()).toMatchObject({
      openAIBaseUrl: "https://api.openai.com/v1",
      anthropicBaseUrl: "http://litellm.local:4000/v1",
      googleBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    });
  });
});
