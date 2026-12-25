import { Renderer } from "@freelensapp/extensions";
import styles from "./text-editor.module.scss";

import type { FocusEvent } from "react";

const {
  Component: { MonacoEditor },
} = Renderer;

interface TextEditorProps {
  id: string;
  /** The accessible name; the title above the editor is not tied to it. */
  label: string;
  language: "json" | "plaintext";
  height: number;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onFocus: () => void;
  onBlur: () => void;
}

/** A field of several lines in the host's editor. */
export const TextEditor = ({
  id,
  label,
  language,
  height,
  placeholder,
  value,
  onChange,
  onFocus,
  onBlur,
}: TextEditorProps) => {
  // The host's editor reports no focus. The events of its own input bubble up to
  // here, and so do those of its widgets, such as the search, which do not leave it.
  const onlyFromOutside = (handler: () => void) => (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) handler();
  };

  return (
    <div onFocus={onlyFromOutside(onFocus)} onBlur={onlyFromOutside(onBlur)}>
      <MonacoEditor
        // Names the text model, which outlives the editor, so that opening the page again reuses it.
        id={`freelens-ai-preferences-${id}`}
        // The host types only the languages it adds to Monaco; without one it falls back to YAML.
        language={language as "json"}
        className={styles.editor}
        // The `flex: 1` of the host's editor would override the height in a flex column.
        style={{ height, flex: "none" }}
        options={{
          ariaLabel: label,
          placeholder,
          lineNumbers: "off",
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          // Lets the page scroll on once the editor has nothing more to scroll.
          scrollbar: { alwaysConsumeMouseWheel: false },
          wordWrap: language === "plaintext" ? "on" : "off",
        }}
        value={value}
        onChange={onChange}
      />
    </div>
  );
};
