import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BUILTIN_PROMPT_SHORTCUTS, parsePromptShortcuts } from "../../../common/chat/prompt-shortcuts";
import { isAgentConfigured } from "../../../common/provider/chat-readiness";
import { formatCost } from "../../../common/provider/model-pricing";
import { isThinkingDisabled, takesReasoningEffort, toReasoningEffort } from "../../../common/provider/reasoning-effort";
import { PreferencesStore } from "../../../common/store";
import { getTextMessage } from "../../business/objects/message-object-provider";
import useChatService from "../../business/service/chat-service";
import { useApplicationStatusStore } from "../../context/application-context";
import { pendingPrompts } from "../ask-dialog/ask-state";
import { type ChatCommand, CommandMenu, matchCommands, SlashMenu } from "../command-menu";
import { Donut } from "../donut";
import styles from "./composer.module.scss";
import { ContextDialog } from "./context-dialog";
import { CostDialog } from "./cost-dialog";
import { EFFORT_TITLES, EffortDialog } from "./effort-dialog";
import { ModelDialog } from "./model-dialog";
import { PermissionModeSelect } from "./permission-mode-select";
import { ToolsDialog } from "./tools-dialog";

const {
  Component: { Button, Icon, NamespaceSelectFilter },
} = Renderer;

// The field grows from one line up to this many.
const MAX_LINES = 9;

// The unsent text outlives the chat page, for a look at another page.
const draftStorageKey = (tabId = "") => `chatInputDraft${tabId}`;

const DIALOGS = {
  model: ModelDialog,
  effort: EffortDialog,
  tools: ToolsDialog,
  context: ContextDialog,
  cost: CostDialog,
};

/** The prompt field of the chat with its controls, and the ready questions above it. */
export const Composer = observer(() => {
  const chat = useApplicationStatusStore();
  const { sendMessageToAgent, compact, stop } = useChatService();
  const preferences = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  const [text, setText] = useState(() => window.sessionStorage.getItem(draftStorageKey(chat.tabId)) ?? "");
  const [menuIndex, setMenuIndex] = useState(0);
  const [menuDismissed, setMenuDismissed] = useState(false);
  const [dialog, setDialog] = useState<keyof typeof DIALOGS>();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // A waiting approval holds the chat as a run does.
  const busy = chat.isLoading || chat.pendingApproval !== undefined;
  const agentConfigured = isAgentConfigured(preferences);

  const { selection } = preferences;
  const takesEffort = selection !== undefined && takesReasoningEffort(selection);
  const effort = toReasoningEffort(preferences.openAIReasoningEffort);
  const effortTitle =
    selection && isThinkingDisabled(preferences, selection)
      ? "No thinking"
      : effort
        ? EFFORT_TITLES[effort]
        : "Default";

  const changeText = (value: string, dismissMenu = false) => {
    setText(value);
    window.sessionStorage.setItem(draftStorageKey(chat.tabId), value);
    setMenuIndex(0);
    setMenuDismissed(dismissMenu);
  };

  const commands: ChatCommand[] = [
    { name: "model", label: `Switch model (${chat.selectedModel || "none"})...`, run: () => setDialog("model") },
    {
      name: "effort",
      label: `Effort (${takesEffort ? effortTitle : "not for this model"})...`,
      disabled: !takesEffort,
      run: () => setDialog("effort"),
    },
    { name: "tools", label: "Tools...", run: () => setDialog("tools") },
    { name: "context", label: "Context...", run: () => setDialog("context") },
    { name: "cost", label: "Cost...", run: () => setDialog("cost") },
    { name: "compact", label: "Compact", disabled: busy || chat.lastInputTokens === 0, run: compact },
    {
      name: "clear",
      label: "Clear conversation",
      run: () => {
        changeText("");
        void chat.clearChat();
      },
    },
    { name: "preferences", label: "Preferences...", run: chat.navigateToPreferences },
  ];
  const matches = matchCommands(commands, text);
  const menuOpen = matches.length > 0 && !menuDismissed;
  const selected = Math.min(menuIndex, matches.length - 1);

  useLayoutEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || 20;
    element.style.height = `${Math.min(element.scrollHeight, lineHeight * MAX_LINES)}px`;
  }, [text]);

  // The prompt of the "Ask AI" dialog, which opened this tab. It is not sent into a run or
  // an approval, which it would end, nor without a model to answer it.
  const { tabId } = chat;
  const askedPrompt = tabId && pendingPrompts.get(tabId);
  useEffect(() => {
    // Taken once: StrictMode runs the effect twice.
    const prompt = tabId && pendingPrompts.take(tabId);
    if (!prompt) return;
    if (busy || !agentConfigured) {
      changeText(text.trim() ? `${text}\n\n${prompt}` : prompt);
    } else {
      sendMessageToAgent(getTextMessage(prompt, true));
    }
  }, [askedPrompt]);

  const send = () => {
    const prompt = text.trim();
    if (!prompt) return;
    const command = commands.find(({ name }) => prompt === `/${name}`);
    if (command) {
      if (command.disabled) return;
      changeText("");
      command.run();
    } else if (!busy) {
      changeText("");
      sendMessageToAgent(getTextMessage(prompt, true));
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // The Enter that ends the input of a composed character is not the user's to send.
    if (event.nativeEvent.isComposing) return;
    if (menuOpen) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) {
        event.preventDefault();
        setMenuIndex((selected + step + matches.length) % matches.length);
        return;
      }
      const command = `/${matches[selected]?.name}`;
      // A command that is complete already is run.
      if (event.key === "Tab" || (event.key === "Enter" && text !== command)) {
        event.preventDefault();
        changeText(command, true);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuDismissed(true);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  // The chips stay while the field has the prompt of one of them, so that another
  // can be picked instead.
  const showBuiltins = preferences.keepBuiltinShortcuts || !chat.chatMessages.some(({ sent }) => sent);
  const shortcuts = [
    ...(showBuiltins ? BUILTIN_PROMPT_SHORTCUTS : []),
    ...parsePromptShortcuts(preferences.promptShortcuts),
  ];
  const showShortcuts = !busy && (text.trim() === "" || shortcuts.some(({ prompt }) => prompt === text));

  const context = Math.round(Math.min(100, (chat.lastInputTokens / chat.getMaxInputTokens()) * 100));
  const limit = preferences.sessionCostLimit;
  const cost = chat.sessionCost === undefined ? undefined : formatCost(chat.sessionCost);
  const costTitle = `Cost of this chat: ${cost}${limit > 0 ? ` of the limit of ${formatCost(limit)}` : ""}`;
  const DialogView = dialog && DIALOGS[dialog];

  return (
    <>
      {showShortcuts && shortcuts.length > 0 && (
        <div className={styles.shortcuts}>
          {shortcuts.map(({ title, prompt }, index) => (
            <button
              key={`${index}-${title}`}
              type="button"
              className={styles.chip}
              title={prompt}
              aria-pressed={prompt === text}
              onClick={() => {
                changeText(prompt === text ? "" : prompt, true);
                textareaRef.current?.focus();
              }}
            >
              {title}
            </button>
          ))}
        </div>
      )}
      <div className={styles.composer}>
        <div className={styles.text}>
          {menuOpen && (
            <SlashMenu
              matches={matches}
              selected={selected}
              onSelect={(command) => changeText(`/${command.name}`, true)}
            />
          )}
          <textarea
            ref={textareaRef}
            className={styles.input}
            rows={1}
            placeholder="Write a message about this cluster..."
            value={text}
            onChange={(event) => changeText(event.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>
        <div className={styles.controls}>
          <div className={styles.left}>
            <CommandMenu commands={commands} />
            {agentConfigured ? (
              <>
                <Donut
                  rings={[context]}
                  label={`${context}%`}
                  ariaLabel={`Context ${context}% used. Show details.`}
                  title={`Context: ${context}% used`}
                  onClick={() => setDialog("context")}
                />
                {chat.sessionCost !== undefined && cost && (
                  <Donut
                    rings={[limit > 0 ? (chat.sessionCost / limit) * 100 : 0]}
                    label={cost}
                    ariaLabel={`${costTitle}. Show details.`}
                    title={costTitle}
                    onClick={() => setDialog("cost")}
                  />
                )}
              </>
            ) : (
              <Button
                primary
                label="Configure agent"
                onClick={chat.navigateToPreferences}
                title="Set an API key and add a model in Freelens AI settings."
              />
            )}
            {agentConfigured && (
              <button
                type="button"
                className={styles.badge}
                title={`Model: ${chat.selectedModel}`}
                aria-label={`Model: ${chat.selectedModel}`}
                onClick={() => setDialog("model")}
              >
                {chat.selectedModel}
              </button>
            )}
            {agentConfigured && takesEffort && (
              <button
                type="button"
                className={`${styles.badge} ${styles.effort}`}
                title={`Effort: ${effortTitle}`}
                aria-label={`Effort: ${effortTitle}`}
                onClick={() => setDialog("effort")}
              >
                {effortTitle}
              </button>
            )}
          </div>
          <div className={styles.right}>
            <PermissionModeSelect />
            <div className={styles.namespaces}>
              <NamespaceSelectFilter id="freelens-ai-namespaces" />
            </div>
            <button
              type="button"
              className={styles.send}
              onClick={busy ? stop : send}
              disabled={!busy && text.trim() === ""}
              title={busy ? "Stop" : "Send"}
              aria-label={busy ? "Stop" : "Send"}
            >
              <Icon material={busy ? "stop" : "send"} small />
            </button>
          </div>
        </div>
      </div>
      {DialogView && <DialogView onClose={() => setDialog(undefined)} />}
    </>
  );
});
