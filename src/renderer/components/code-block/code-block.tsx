import { Renderer } from "@freelensapp/extensions";
import styles from "./code-block.module.scss";
import { useCodeBlockHook } from "./code-block-hook";
import { CopyButton } from "./copy-button";

import type { HTMLAttributes, ReactNode } from "react";

const {
  Component: { MonacoEditor },
} = Renderer;

type CodeBlockProps = {
  inline?: boolean;
  children: ReactNode;
  language?: string;
  props?: HTMLAttributes<HTMLElement>;
};

export const CodeBlock = ({ inline, children, language, props }: CodeBlockProps) => {
  const codeBlockHook = useCodeBlockHook({ children, language });

  if (inline) {
    return (
      <code className={styles.codeBlockInlineContainer} {...props}>
        {children}
      </code>
    );
  }

  return (
    <div className={styles.codeBlockContainer}>
      <div className={styles.codeBlockToolbar}>
        <span className={styles.codeBlockToolbarLanguage}>{language ?? "text"}</span>
        <div className={styles.codeBlockToolbarActions}>
          {codeBlockHook.isExecutable(language) && (
            <button
              type="button"
              onClick={codeBlockHook.executeCommand}
              className={styles.codeBlockButton}
              title="Run in the terminal of the cluster"
            >
              Run
            </button>
          )}
          {codeBlockHook.hasManagedFields && (
            <button type="button" onClick={codeBlockHook.toggleManagedFields} className={styles.codeBlockButton}>
              {codeBlockHook.managedFieldsHidden ? "Show managedFields" : "Hide managedFields"}
            </button>
          )}
          <CopyButton text={codeBlockHook.text} />
        </div>
      </div>
      <MonacoEditor
        readOnly
        className={styles.codeBlockEditor}
        language={codeBlockHook.getMonacoLanguage(language)}
        value={codeBlockHook.text}
        style={{ height: codeBlockHook.editorHeight }}
        options={{
          // Sizes the editor when a folded section that has it opens.
          automaticLayout: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          scrollbar: { alwaysConsumeMouseWheel: false },
        }}
      />
    </div>
  );
};
