import { Renderer } from "@freelensapp/extensions";
import { type ReactNode, useEffect } from "react";
import styles from "./dialog.module.scss";

const {
  Component: { Icon },
} = Renderer;

export interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** A dialog over the chat, closed with its button, with Escape and with a click beside it. */
export const Dialog = ({ title, onClose, children }: DialogProps) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.dialog} role="dialog" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
          <Icon material="close" small interactive tooltip="Close" onClick={onClose} />
        </div>
        {children}
      </div>
    </div>
  );
};
