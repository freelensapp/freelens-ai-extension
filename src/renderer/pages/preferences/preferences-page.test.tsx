// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BASE_PROMPT } from "../../../common/agent/base-prompt";
import { AIProviders, PROVIDERS } from "../../../common/provider/ai-models";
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

// The Select stand-ins in the order of the page: the provider of a new model, the
// model, then the reasoning effort.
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

    fireEvent.click(within(selects()[2]).getByRole("button", { name: "High" }));
    expect(store().openAIReasoningEffort).toBe("high");

    fireEvent.click(within(selects()[2]).getByRole("button", { name: "Clear" }));
    expect(store().openAIReasoningEffort).toBe("");
  });

  it("adds a model of the provider picked, and keeps OpenAI when the provider is cleared", () => {
    render(<PreferencesPage extension={extension} />);

    fireEvent.click(within(selects()[0]).getByRole("button", { name: "Clear" }));
    addByName(" o4-mini ");

    expect(store().models.at(-1)).toEqual({ provider: AIProviders.OPEN_AI, name: "o4-mini" });
    expect(screen.getByText("o4-mini")).toBeDefined();
    expect(screen.getAllByText(PROVIDERS[AIProviders.OPEN_AI].label).length).toBeGreaterThan(1);
  });

  it("selects an added model that can be used when the selected one cannot", () => {
    store().savedKeys = [AIProviders.ANTHROPIC];
    store().setProviderEnabled(AIProviders.ANTHROPIC, true);
    render(<PreferencesPage extension={extension} />);

    fireEvent.click(within(selects()[0]).getByRole("button", { name: "Anthropic" }));
    addByName("claude-opus-5-6");
    expect(store().selection).toEqual({ provider: AIProviders.ANTHROPIC, name: "claude-opus-5-6" });

    addByName("claude-haiku-5-5");
    expect(store().selectedModel).toBe("claude-opus-5-6");
  });

  it("shows the fields of a provider, and offers it for a new model, only while it is turned on", () => {
    store().savedKeys = [AIProviders.ANTHROPIC];
    render(<PreferencesPage extension={extension} />);
    const toggle = (label: string) => fireEvent.click(screen.getByRole("switch", { name: `Use ${label}` }));
    const keyField = (label: string) => screen.queryByRole("group", { name: `${label} API key` });

    expect(keyField("OpenAI")).not.toBeNull();
    expect(keyField("Anthropic")).toBeNull();
    expect(keyField("Google Gemini")).toBeNull();
    expect(within(selects()[0]).queryByRole("button", { name: "Anthropic" })).toBeNull();

    toggle("Anthropic");
    expect(store().toJSON().enabledProviders).toEqual([AIProviders.OPEN_AI, AIProviders.ANTHROPIC]);
    expect(keyField("Anthropic")).not.toBeNull();
    addByName("new-claude");
    expect(store().models.at(-1)).toEqual({ provider: AIProviders.ANTHROPIC, name: "new-claude" });

    toggle("Anthropic");
    expect(keyField("Anthropic")).toBeNull();
    expect(store().toJSON().savedKeys).toEqual([AIProviders.ANTHROPIC]);
    addByName("new-gpt");
    expect(store().models.at(-1)).toEqual({ provider: AIProviders.OPEN_AI, name: "new-gpt" });

    toggle("OpenAI");
    expect(screen.getAllByText("OpenAI (off)")).toHaveLength(1);
    expect(screen.getByText("Turn on a provider to add its models.")).toBeDefined();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("saves the base URL of each provider on its own", () => {
    store().setProviderEnabled(AIProviders.ANTHROPIC, true);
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

  it("selects the first model that is added, also before the key is saved", () => {
    render(<PreferencesPage extension={extension} />);
    expect(store().selection).toBeUndefined();

    addByName("first");
    addByName("second");

    expect(store().selection).toEqual({ provider: AIProviders.OPEN_AI, name: "first" });
  });

  it("falls back to another model when the selected one is removed, and to none after the last one", () => {
    const [first, second] = ["first", "second"].map((name) => ({ provider: AIProviders.OPEN_AI, name }));
    store().models = [first, second];
    store().selectModel(first);
    render(<PreferencesPage extension={extension} />);

    fireEvent.click(screen.getAllByRole("button", { name: "Remove model" })[0]);

    expect(store().models.map((model) => model.name)).not.toContain(first.name);
    expect(store().selectedModel).toBe(second.name);

    fireEvent.click(screen.getByRole("button", { name: "Remove model" }));
    expect(store().selection).toBeUndefined();
    // An empty list stays empty when it is loaded again.
    store().fromStore(store().toJSON());
    expect(store().models).toEqual([]);
  });
});
