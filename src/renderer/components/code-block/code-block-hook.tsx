import { Renderer } from "@freelensapp/extensions";
import * as React from "react";
import { hasManagedFields as detectManagedFields, stripManagedFields } from "./managed-fields";

const { useState } = React;

const {
  Component: { createTerminalTab, terminalStore },
} = Renderer;

type useCodeBlockHookProps = {
  children: React.ReactNode;
  language?: string;
};

// The Freelens host only registers the YAML and JSON tokenizers for Monaco; any
// other language is rendered as plain text in the editor.
const MONACO_LANGUAGES = ["yaml", "json"] as const;
type MonacoLanguage = (typeof MONACO_LANGUAGES)[number];

// Monaco is sized to the content but kept within a sensible window so short
// snippets stay compact and long ones scroll instead of taking over the chat.
// The values are close to the metrics of its default font.
const LINE_HEIGHT = 19;
const PADDING = 16;
const MIN_LINES = 3;
const MAX_LINES = 24;

export const useCodeBlockHook = ({ children, language }: useCodeBlockHookProps) => {
  // managedFields is hidden by default; the toolbar gadget toggles it back on.
  const [managedFieldsHidden, setManagedFieldsHidden] = useState(true);
  const fullText = String(children).replace(/\n$/, "");
  const hasManagedFields = language === "yaml" && detectManagedFields(fullText);
  const text = hasManagedFields && managedFieldsHidden ? stripManagedFields(fullText) : fullText;
  const lineCount = text.split("\n").length;
  const shellId = "FreeLensAI-tabid";

  const toggleManagedFields = () => setManagedFieldsHidden((value) => !value);

  const isExecutable = (language?: string) => {
    return (
      language && ["bash", "sh", "shell", "zsh", "cmd", "powershell", "ps1", "pwsh", "dos", "fish"].includes(language)
    );
  };

  const executeCommand = () => {
    let terminal = terminalStore.getTerminal(shellId);
    if (terminal === undefined) {
      createTerminalTab({ title: "FreeLens AI", id: shellId });
    }

    // Multiline commands are executed in reverse order by the terminal.
    // I reverse them to ensure they are executed in the correct order.
    const parts = text.split("\n");
    parts.reverse();
    const reversedCommand = parts.join("\n");

    terminalStore.sendCommand(reversedCommand, {
      enter: true,
      tabId: shellId,
    });
  };

  const getMonacoLanguage = (language?: string): MonacoLanguage | undefined =>
    MONACO_LANGUAGES.includes(language as MonacoLanguage) ? (language as MonacoLanguage) : undefined;

  const editorHeight = Math.min(Math.max(lineCount, MIN_LINES), MAX_LINES) * LINE_HEIGHT + PADDING;

  return {
    text,
    hasManagedFields,
    managedFieldsHidden,
    toggleManagedFields,
    executeCommand,
    isExecutable,
    getMonacoLanguage,
    editorHeight,
  };
};
