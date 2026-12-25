import { type MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from "react";
import styles from "./command-menu.module.scss";

import type { ChatCommand } from "./commands";

/** The "/" button of the prompt field, with a menu of the actions of the chat and their slash commands. */
export const CommandMenu = ({ commands }: { commands: ChatCommand[] }) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onMouseDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [open]);

  // The prompt field keeps the focus.
  const keepFocus = (event: ReactMouseEvent) => event.preventDefault();

  return (
    <div className={styles.container} ref={containerRef}>
      <button
        type="button"
        className={styles.trigger}
        title="Commands"
        aria-label="Commands"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        /
      </button>
      {open && (
        <div className={styles.popover} role="menu">
          {commands.map(({ name, label, disabled, run }) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              className={styles.item}
              disabled={disabled}
              onMouseDown={keepFocus}
              onClick={() => {
                setOpen(false);
                run();
              }}
            >
              <span className={styles.label}>{label}</span>
              <span className={styles.name}>/{name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
