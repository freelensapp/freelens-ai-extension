/** An action of the chat, in the "/" menu and as a slash command of the prompt field. */
export interface ChatCommand {
  /** Without the slash. */
  name: string;
  label: string;
  disabled?: boolean;
  run: () => void;
}

/** The commands that the text could become; none once it is more than the start of a command. */
export const matchCommands = (commands: ChatCommand[], text: string): ChatCommand[] =>
  /^\/\S*$/.test(text) ? commands.filter(({ name }) => name.startsWith(text.slice(1).toLowerCase())) : [];
