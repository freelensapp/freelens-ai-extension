import { Renderer } from "@freelensapp/extensions";
import * as MobxReact from "mobx-react";
import * as React from "react";
import { basePromptToStore, DEFAULT_BASE_PROMPT } from "../../../common/agent/base-prompt";
import { AIProviders, PROVIDERS, REASONING_EFFORTS } from "../../../common/provider/ai-models";
import { addModel, removeModel } from "../../../common/provider/model-list";
import { TextEditor } from "../../components/text-editor/text-editor";
import { ApiKeyField, type ApiKeyFieldProps } from "./api-key-field";
import { ModelPicker } from "./model-picker";
import styles from "./preferences-page.module.scss";

const { observer } = MobxReact;
const { useCallback, useEffect, useRef, useState } = React;

import { DEFAULT_POD_LOGS_TAIL_LINES, PreferencesStore } from "../../../common/store";

interface DraftFieldProps {
  value: string;
  onChange: (next: string) => void;
  onFocus: () => void;
  onBlur: () => void;
}

/**
 * Binds a controlled text field to a store value, committing only on blur.
 *
 * Writing to the persisted store on every keystroke is expensive and, because
 * the store value flows back into the controlled element, repositions the caret
 * to the end mid-typing. Instead the draft updates locally while editing and the
 * `commit` callback fires once when the field loses focus. A focus guard keeps
 * external store updates from clobbering an in-progress edit, and any pending
 * draft is flushed on unmount so the last edit is never lost. After a commit the
 * field shows what `read` gives, which can differ from what was typed.
 */
function useStoreValueOnBlur(read: () => string, commit: (next: string) => void): DraftFieldProps {
  const value = read();
  const [draft, setDraft] = useState<string>(value);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const valueRef = useRef(value);
  valueRef.current = value;
  const focusedRef = useRef(false);
  const readRef = useRef(read);
  readRef.current = read;
  const commitRef = useRef(commit);
  commitRef.current = commit;

  // Reflect external changes (store load/reset) only while not editing, so a
  // blur commit (which updates the store) never moves the caret.
  useEffect(() => {
    if (!focusedRef.current) setDraft(value);
  }, [value]);

  // Flush a pending draft on unmount in case the field never blurred.
  useEffect(
    () => () => {
      if (draftRef.current !== valueRef.current) commitRef.current(draftRef.current);
    },
    [],
  );

  const onChange = useCallback((next: string) => setDraft(next), []);
  const onFocus = useCallback(() => {
    focusedRef.current = true;
  }, []);
  const onBlur = useCallback(() => {
    focusedRef.current = false;
    if (draftRef.current === valueRef.current) return;
    commitRef.current(draftRef.current);
    // The commit may leave the stored value as it was, and then no effect runs.
    setDraft(readRef.current());
  }, []);

  return { value: draft, onChange, onFocus, onBlur };
}

const {
  Component: { Icon, Input, Select, Switch, HorizontalLine },
} = Renderer;

type SelectOption<T> = Renderer.Component.SelectOption<T>;

const REASONING_EFFORT_LABELS: Record<(typeof REASONING_EFFORTS)[number], string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Maximum",
};

const REASONING_EFFORT_OPTIONS: SelectOption<string>[] = [
  { value: "", label: "Default" },
  ...REASONING_EFFORTS.map((effort) => ({ value: effort, label: REASONING_EFFORT_LABELS[effort] })),
];

interface ProviderSectionProps extends ApiKeyFieldProps {
  hint?: string;
  children?: React.ReactNode;
}

/**
 * A provider with its switch; its API key, base URL and `children` show while it is
 * turned on, which turns off the other ones.
 */
const ProviderSection = observer(({ extension, provider, hint, children }: ProviderSectionProps) => {
  const preferencesStore = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  const { label, baseUrlPreference, defaultBaseUrl } = PROVIDERS[provider];
  const enabled = preferencesStore.activeProvider === provider;

  return (
    <div className={styles.provider}>
      <div className={styles.providerHeader}>
        <span className={styles.providerName}>{label}</span>
        <Switch
          aria-label={`Use ${label}`}
          checked={enabled}
          onChange={(checked: boolean) => (preferencesStore.activeProvider = checked ? provider : null)}
        />
      </div>
      {hint && <div className={styles.hint}>{hint}</div>}
      {enabled && (
        <div className={styles.providerFields}>
          <ApiKeyField extension={extension} provider={provider} />
          <div className={styles.label}>Base URL</div>
          <Input
            aria-label={`${label} base URL`}
            placeholder={defaultBaseUrl}
            value={preferencesStore[baseUrlPreference]}
            onChange={(value: string) => (preferencesStore[baseUrlPreference] = value)}
          />
          {children}
        </div>
      )}
    </div>
  );
});

export const PreferencesPage = observer(({ extension }: { extension: Renderer.LensExtension }) => {
  const preferencesStore: PreferencesStore = PreferencesStore.getInstanceOrCreate<PreferencesStore>();

  const { activeProvider } = preferencesStore;

  const customAgentRulesField = useStoreValueOnBlur(
    () => preferencesStore.customAgentRules,
    (next) => (preferencesStore.customAgentRules = next),
  );
  const basePromptField = useStoreValueOnBlur(
    () => preferencesStore.basePrompt || DEFAULT_BASE_PROMPT,
    (next) => (preferencesStore.basePrompt = basePromptToStore(next)),
  );
  const mcpConfigurationField = useStoreValueOnBlur(
    () => preferencesStore.mcpConfiguration,
    (next) => void preferencesStore.updateMcpConfiguration(next),
  );

  const promptShortcutsField = useStoreValueOnBlur(
    () => preferencesStore.promptShortcuts,
    (next) => (preferencesStore.promptShortcuts = next),
  );
  const contextSizeField = useStoreValueOnBlur(
    () => (preferencesStore.openAIContextSize > 0 ? String(preferencesStore.openAIContextSize) : ""),
    (next) => (preferencesStore.openAIContextSize = Math.max(0, Number.parseInt(next, 10) || 0)),
  );
  // On blur, since "0." on the way to "0.5" is not a number to save.
  const sessionCostLimitField = useStoreValueOnBlur(
    () => String(preferencesStore.sessionCostLimit),
    (next) => {
      const parsed = Number.parseFloat(next);
      preferencesStore.sessionCostLimit = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    },
  );

  return (
    <>
      <div className={styles.sectionTitle}>Providers</div>
      <div className={styles.sectionHint}>
        One provider is used at a time: turning one on turns off the others. Each keeps its API key, its base URL and
        its models.
      </div>
      <ProviderSection
        extension={extension}
        provider={AIProviders.OPEN_AI}
        hint="OpenAI itself, or any endpoint with an OpenAI-compatible API, such as LiteLLM or Ollama."
      >
        <div className={styles.label}>Disable thinking mode</div>
        <div className={styles.hint}>
          Asks DeepSeek, Qwen and other models behind your own base URL, such as those of Ollama or LiteLLM, to answer
          without thinking first. It takes precedence over the reasoning effort, and does not apply to the models of
          OpenAI.
        </div>
        <Switch
          className={styles.switch}
          label="Disable thinking mode"
          checked={preferencesStore.disableThinking}
          onChange={(checked: boolean) => (preferencesStore.disableThinking = checked)}
        />
        <div className={styles.label}>Context size, in tokens</div>
        <div className={styles.hint}>
          The context that a model behind your own base URL was loaded with. Leave it empty for LM Studio and Ollama,
          which tell it, and for a gateway to the models of the known providers. Results of tools that do not fit are
          cut, and a note in the chat tells it.
        </div>
        <Input
          type="number"
          min={0}
          step={1024}
          aria-label="Context size"
          placeholder="Not set"
          {...contextSizeField}
        />
      </ProviderSection>
      <ProviderSection extension={extension} provider={AIProviders.ANTHROPIC} />
      <ProviderSection extension={extension} provider={AIProviders.GOOGLE} />

      <HorizontalLine />

      <div className={styles.sectionTitle}>Models</div>
      {activeProvider ? (
        <>
          <div className={styles.sectionHint}>
            The models of {PROVIDERS[activeProvider].label} that the chat offers. Add them from the list of the
            provider, or type a name.
          </div>
          {preferencesStore.offeredModels.map((model) => (
            <div key={model.name} className={styles.modelRow}>
              <span className={styles.modelName}>{model.name}</span>
              <Icon
                material="delete"
                small
                interactive
                tooltip="Remove model"
                onClick={() => (preferencesStore.models = removeModel(preferencesStore.models, model))}
              />
            </div>
          ))}
          <div className={styles.addModelRow}>
            <ModelPicker
              key={activeProvider}
              provider={activeProvider}
              onPick={(name) => (preferencesStore.models = addModel(preferencesStore.models, activeProvider, name))}
            />
          </div>
        </>
      ) : (
        <div className={styles.sectionHint}>Turn on a provider to add its models.</div>
      )}
      <div className={styles.label}>Reasoning effort</div>
      <div className={styles.hint}>
        Applied to the models of Anthropic and Google, and to the reasoning models of OpenAI (o-series, gpt-5.x,
        gpt-6.x), DeepSeek and Qwen. A provider gets the nearest effort that the model has; an OpenAI-compatible
        endpoint of your own gets your choice as it is and may refuse it.
      </div>
      <Select
        options={REASONING_EFFORT_OPTIONS}
        value={preferencesStore.openAIReasoningEffort}
        onChange={(option: SelectOption<string> | null) =>
          (preferencesStore.openAIReasoningEffort = option?.value ?? "")
        }
        themeName="lens"
      />

      <HorizontalLine />

      <div className={styles.sectionTitle}>Chat</div>
      <div className={styles.label}>Cost limit of a chat, in US dollars</div>
      <div className={styles.hint}>
        The cost ring next to the prompt fills up to this amount, turns amber at 70% of it and red at 90%. A note in the
        chat tells when it is reached; the agent goes on. 0 turns it off.
      </div>
      <Input type="number" min={0} step={0.5} {...sessionCostLimitField} />
      <div className={styles.label}>Your ready questions</div>
      <div className={styles.hint}>
        A JSON array of {'{ "title", "prompt" }'}, shown as buttons above the prompt. A click puts the prompt into the
        field.
      </div>
      <TextEditor
        id="ready-questions"
        label="Your ready questions"
        language="json"
        height={100}
        {...promptShortcutsField}
      />
      <div className={styles.label}>Keep the built-in questions during a chat</div>
      <div className={styles.hint}>
        When disabled, they show only until the first message of a chat. Your own questions always show.
      </div>
      <Switch
        className={styles.switch}
        label="Keep the built-in questions during a chat"
        checked={preferencesStore.keepBuiltinShortcuts}
        onChange={(checked: boolean) => (preferencesStore.keepBuiltinShortcuts = checked)}
      />

      <HorizontalLine />

      <div className={styles.sectionTitle}>Agent prompt</div>
      <div className={styles.sectionHint}>
        The instructions of the agent, from your next message on. With MCP enabled, the agent gets none of them.
      </div>
      <div className={styles.label}>Custom agent rules</div>
      <div className={styles.hint}>
        Extra rules added after the base prompt. Use them to set your own conventions, preferences, or constraints.
      </div>
      <TextEditor
        id="rules"
        label="Custom agent rules"
        language="plaintext"
        height={150}
        placeholder="e.g. Always answer in English. Prefer kubectl examples over Helm."
        {...customAgentRulesField}
      />
      <div className={styles.label}>Change the base prompt</div>
      <div className={styles.hint}>
        The base prompt tells the agent its role and how to use the tools. A changed one is not updated with the
        extension; for instructions of your own, the custom agent rules are the better place.
      </div>
      <Switch
        className={styles.switch}
        label="Change the base prompt"
        checked={preferencesStore.basePromptEnabled}
        onChange={(checked: boolean) => (preferencesStore.basePromptEnabled = checked)}
      />
      {preferencesStore.basePromptEnabled && (
        <>
          <div className={styles.label}>Base prompt</div>
          <div className={styles.hint}>
            Clear it to return to the default. It only guides the agent: what needs your approval is decided by the
            permission mode of the chat and the preferences below.
          </div>
          <TextEditor id="base-prompt" label="Base prompt" language="plaintext" height={300} {...basePromptField} />
        </>
      )}

      <HorizontalLine />
      <div>
        <div className={styles.mcpEnabledLabel}>Enable MCP</div>
        <Switch
          className={styles.switch}
          label="Enable MCP"
          checked={preferencesStore.mcpEnabled}
          onChange={(checked: boolean) => (preferencesStore.mcpEnabled = checked)}
        />
        <div>
          <div className={styles.mcpConfigurationLabel}>MCP JSON Configuration</div>
          <div className={styles.hint}>
            Saved in clear text in the preferences file of the extension, tokens in &quot;env&quot; and
            &quot;headers&quot; included.
          </div>
          <TextEditor
            id="mcp"
            label="MCP JSON Configuration"
            language="json"
            height={250}
            placeholder="Paste or edit your MCP JSON configuration here"
            {...mcpConfigurationField}
          />
        </div>
      </div>

      <HorizontalLine />

      <div className={styles.sectionTitle}>Approvals</div>
      <div className={styles.label}>Offer the YOLO mode</div>
      <div className={styles.hint}>
        Adds a permission mode to the chat in which the agent never asks, not even before it deletes something. Text in
        logs or resources can mislead the agent, and nothing stops it then. Turning this off returns every chat in the
        YOLO mode to Manual.
      </div>
      <Switch
        className={styles.switch}
        label="Offer the YOLO mode"
        checked={preferencesStore.yoloModeEnabled}
        onChange={(checked: boolean) => (preferencesStore.yoloModeEnabled = checked)}
      />

      <HorizontalLine />

      <div className={styles.sectionTitle}>Secrets</div>
      <div className={styles.label}>Require approval before reading the values of Secrets</div>
      <div className={styles.hint}>
        The values the agent reads are sent to the provider of the model, and stay in the stored conversation until you
        clear the chat. When enabled, the agent asks for confirmation first. Without the values, it always sees the
        names of the keys.
      </div>
      <Switch
        className={styles.switch}
        label="Require approval before reading the values of Secrets"
        checked={preferencesStore.secretsRequireApproval}
        onChange={(checked: boolean) => (preferencesStore.secretsRequireApproval = checked)}
      />

      <HorizontalLine />

      <div className={styles.sectionTitle}>Pod logs</div>
      <div className={styles.label}>Require approval before reading pod logs</div>
      <div className={styles.hint}>
        Pod logs can contain secrets or personal data. When enabled, the agent asks for confirmation before reading
        container logs.
      </div>
      <Switch
        className={styles.switch}
        label="Require approval before reading pod logs"
        checked={preferencesStore.podLogsRequireApproval}
        onChange={(checked: boolean) => (preferencesStore.podLogsRequireApproval = checked)}
      />
      <div className={styles.label}>Default tail lines</div>
      <div className={styles.hint}>
        Number of lines read from the end of the logs when the agent does not request a specific amount.
      </div>
      <Input
        type="number"
        placeholder={String(DEFAULT_POD_LOGS_TAIL_LINES)}
        value={String(preferencesStore.podLogsTailLines)}
        onChange={(value: string) => {
          const parsed = Number.parseInt(value, 10);
          preferencesStore.podLogsTailLines =
            Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_POD_LOGS_TAIL_LINES;
        }}
      />
    </>
  );
});
