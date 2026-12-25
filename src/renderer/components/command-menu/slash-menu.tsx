import styles from "./command-menu.module.scss";

import type { ChatCommand } from "./commands";

export interface SlashMenuProps {
  matches: ChatCommand[];
  /** The index of the highlighted command. */
  selected: number;
  onSelect: (command: ChatCommand) => void;
}

/** The commands that complete the text of the prompt field; the keys are handled there. */
export const SlashMenu = ({ matches, selected, onSelect }: SlashMenuProps) => (
  <div className={`${styles.popover} ${styles.wide}`} role="listbox" aria-label="Commands">
    {matches.map((command, index) => (
      <button
        key={command.name}
        type="button"
        role="option"
        aria-selected={index === selected}
        className={index === selected ? `${styles.item} ${styles.selected}` : styles.item}
        // Not on click: the prompt field would lose the focus first.
        onMouseDown={(event) => {
          event.preventDefault();
          onSelect(command);
        }}
      >
        <span className={styles.name}>/{command.name}</span>
        <span className={styles.label}>{command.label}</span>
      </button>
    ))}
  </div>
);
