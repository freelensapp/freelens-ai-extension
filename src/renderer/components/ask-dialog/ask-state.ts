import { observable, runInAction } from "mobx";

import type { AskTarget } from "../../../common/chat/ask";

// What goes from the menu of an object to the dialog, and from the dialog to the
// chat. The menu item is gone with its menu, and the chat page is not there while the
// dialog is open over another page, so the three share the state of this module: they
// are all in the bundle of one cluster frame.

const target = observable.box<AskTarget | undefined>(undefined, { deep: false });
const prompts = observable.map<string, string>();

export const askDialog = {
  get target(): AskTarget | undefined {
    return target.get();
  },
  open: (value: AskTarget) => target.set(value),
  close: () => target.set(undefined),
};

/** The prompts of the dialog, each waiting for the chat of its dock tab. */
export const pendingPrompts = {
  get: (tabId: string): string | undefined => prompts.get(tabId),
  set: (tabId: string, prompt: string) => runInAction(() => prompts.set(tabId, prompt)),
  /** Hands the prompt over, once. */
  take: (tabId: string): string | undefined => {
    const prompt = prompts.get(tabId);
    runInAction(() => prompts.delete(tabId));
    return prompt;
  },
};
