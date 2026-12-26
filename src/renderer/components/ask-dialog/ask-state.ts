import { observable } from "mobx";

import type { AskTarget } from "../../../common/chat/ask";

// What goes from the menu of an object to the dialog, and from the dialog to the
// chat. The menu item is gone with its menu, and the chat page is not there while the
// dialog is open over another page, so the three share the state of this module: they
// are all in the bundle of one cluster frame.

const target = observable.box<AskTarget | undefined>(undefined, { deep: false });
const prompt = observable.box<string | undefined>(undefined);

export const askDialog = {
  get target(): AskTarget | undefined {
    return target.get();
  },
  open: (value: AskTarget) => target.set(value),
  close: () => target.set(undefined),
};

/** The prompt of the dialog that waits for the chat. */
export const pendingPrompt = {
  get value(): string | undefined {
    return prompt.get();
  },
  set: (value: string) => prompt.set(value),
  /** Hands the prompt over, once. */
  take: (): string | undefined => {
    const value = prompt.get();
    prompt.set(undefined);
    return value;
  },
};
