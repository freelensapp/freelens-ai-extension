import { useState } from "react";
import styles from "./code-block.module.scss";

export const CopyButton = ({ text, className }: { text: string; className?: string }) => {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <button type="button" className={`${styles.codeBlockButton} ${className ?? ""}`} onClick={copy}>
      {copied ? "Copied" : "Copy"}
    </button>
  );
};
