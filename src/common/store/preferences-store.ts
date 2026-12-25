import { Common } from "@freelensapp/extensions";
import { makeObservable, observable, toJS } from "mobx";
import { type CustomModel, DEFAULT_MODELS, DEFAULT_OPENAI_BASE_URL } from "../provider/ai-models";
import { resolveSelectedModel } from "../provider/model-list";

import type { PermissionMode } from "../agent/permission-mode";
import type { MessageObject } from "../objects/message-object";

const DEFAULT_SELECTED_MODEL = DEFAULT_MODELS[0]?.name ?? "";

export interface PreferencesModel {
  /**
   * Empty, but for a key that an earlier version saved here in clear text,
   * until main has moved it into the credentials. It stays in the model so that
   * the saved value is overwritten: the host saves each key of the model and
   * never deletes one that it no longer gets.
   */
  openAIKey: string;
  openAIBaseUrl: string;
  openAIReasoningEffort: string;
  disableThinking: boolean;
  aiProxyPort: number | null;
  /** Always null. Kept in the model for the reason of `openAIKey`: an earlier version saved the token here. */
  aiProxyToken: null;
  openAIKeySaved: boolean;
  openAIKeyFromEnvironment: boolean;
  selectedModel: string;
  models: CustomModel[];
  mcpEnabled: boolean;
  mcpConfiguration: string;
  secretsRequireApproval: boolean;
  podLogsRequireApproval: boolean;
  podLogsTailLines: number;
  customAgentRules: string;
  basePromptEnabled: boolean;
  basePrompt: string;
  yoloModeEnabled: boolean;
  sessionCostLimit: number;
  promptShortcuts: string;
  keepBuiltinShortcuts: boolean;
}

export const DEFAULT_POD_LOGS_TAIL_LINES = 1000;
export const DEFAULT_SESSION_COST_LIMIT = 5;

export class PreferencesStore extends Common.Store.ExtensionStore<PreferencesModel> {
  // Persistent
  // Never the key in use, which the host keeps encrypted: only what an earlier
  // version left in the file, for main to move (src/main/provider/openai-key.ts).
  openAIKey: string = "";
  openAIBaseUrl: string = DEFAULT_OPENAI_BASE_URL;
  openAIReasoningEffort: string = "";
  disableThinking: boolean = false;
  // Port of the local bridge to the agents in main (src/main/bridge/), null
  // while it is not running. Written by main on activation. The token is not
  // here, since the host writes the store to disk: a cluster frame asks main for
  // it over IPC (src/common/bridge/connection.ts).
  aiProxyPort: number | null = null;
  // Whether a key is saved in the extension's credentials. Set by main on
  // activation and by the preferences page, which saves and removes the key.
  openAIKeySaved: boolean = false;
  // Whether main found OPENAI_API_KEY in its environment. Set by main on
  // activation, so the renderer can tell whether a key is available without
  // ever receiving the key itself.
  openAIKeyFromEnvironment: boolean = false;
  selectedModel: string = DEFAULT_SELECTED_MODEL;
  models: CustomModel[] = [...DEFAULT_MODELS];
  mcpEnabled: boolean = false;
  mcpConfiguration: string = "";
  // When enabled, reading the values of Secrets goes through the approval gate:
  // what the agent reads is sent to the model's provider. Enabled by default.
  secretsRequireApproval: boolean = true;
  // When enabled, reading pod logs goes through the human-in-the-loop approval
  // gate (logs can contain secrets/PII). Enabled by default.
  podLogsRequireApproval: boolean = true;
  // Default number of tail lines fetched when reading pod logs.
  podLogsTailLines: number = DEFAULT_POD_LOGS_TAIL_LINES;
  // User-provided extra agent rules appended to every agent's system message.
  customAgentRules: string = "";
  // Whether the agent gets `basePrompt` instead of the default, and the preferences show it.
  basePromptEnabled: boolean = false;
  // The user's own base prompt, empty for the default (src/common/agent/base-prompt.ts).
  // Kept, but not used, while `basePromptEnabled` is off.
  basePrompt: string = "";
  // Whether the chat offers the permission mode that never asks.
  yoloModeEnabled: boolean = false;
  // The cost of one conversation, in US dollars, at which the cost ring of the
  // chat is full; 0 for none. It stops nothing.
  sessionCostLimit: number = DEFAULT_SESSION_COST_LIMIT;
  // The user's own ready questions of the chat, a JSON array (src/common/chat/prompt-shortcuts.ts).
  promptShortcuts: string = "[]";
  // Whether the built-in ones stay after the first message of a chat.
  keepBuiltinShortcuts: boolean = true;

  // Not persistent
  explainEvent: MessageObject = {} as MessageObject;
  // Not persistent: the permission mode of the chat of this frame while it is one
  // that a restart does not keep. The others are in ChatSessionStore.
  temporaryMode: PermissionMode | null = null;

  constructor() {
    super({
      configName: "freelens-ai-preferences-store",
      defaults: {
        openAIKey: "",
        openAIBaseUrl: DEFAULT_OPENAI_BASE_URL,
        openAIReasoningEffort: "",
        disableThinking: false,
        aiProxyPort: null,
        aiProxyToken: null,
        openAIKeySaved: false,
        openAIKeyFromEnvironment: false,
        selectedModel: DEFAULT_SELECTED_MODEL,
        models: [...DEFAULT_MODELS],
        mcpEnabled: false,
        secretsRequireApproval: true,
        podLogsRequireApproval: true,
        podLogsTailLines: DEFAULT_POD_LOGS_TAIL_LINES,
        customAgentRules: "",
        basePromptEnabled: false,
        basePrompt: "",
        yoloModeEnabled: false,
        sessionCostLimit: DEFAULT_SESSION_COST_LIMIT,
        promptShortcuts: "[]",
        keepBuiltinShortcuts: true,
        mcpConfiguration: JSON.stringify(
          {
            mcpServers: {
              kubernetes: {
                command: "npx",
                args: ["mcp-server-kubernetes"],
              },
            },
          },
          null,
          2,
        ),
      },
    });
    // The annotation map on plain fields rather than `@observable accessor`
    // fields: `makeObservable` runs after the field initializers, the fields stay
    // own properties of the instance, and `toJSON()`, which the host persists,
    // reads them as they are. Accessor fields would keep the values behind
    // getters on the prototype, which `toJS()` and spreading do not see.
    makeObservable(this, {
      openAIKey: observable,
      openAIBaseUrl: observable,
      openAIReasoningEffort: observable,
      disableThinking: observable,
      aiProxyPort: observable,
      openAIKeySaved: observable,
      openAIKeyFromEnvironment: observable,
      selectedModel: observable,
      models: observable,
      mcpEnabled: observable,
      mcpConfiguration: observable,
      secretsRequireApproval: observable,
      podLogsRequireApproval: observable,
      podLogsTailLines: observable,
      customAgentRules: observable,
      basePromptEnabled: observable,
      basePrompt: observable,
      yoloModeEnabled: observable,
      sessionCostLimit: observable,
      promptShortcuts: observable,
      keepBuiltinShortcuts: observable,
      explainEvent: observable,
      temporaryMode: observable,
    });
  }

  async updateMcpConfiguration(newMcpConfiguration: string) {
    this.mcpConfiguration = newMcpConfiguration;
  }

  fromStore(preferencesModel: PreferencesModel): void {
    this.openAIKey = preferencesModel.openAIKey ?? "";
    this.openAIBaseUrl = preferencesModel.openAIBaseUrl || DEFAULT_OPENAI_BASE_URL;
    this.openAIReasoningEffort = preferencesModel.openAIReasoningEffort ?? "";
    this.disableThinking = preferencesModel.disableThinking ?? false;
    this.aiProxyPort = preferencesModel.aiProxyPort ?? null;
    this.openAIKeySaved = preferencesModel.openAIKeySaved ?? false;
    this.openAIKeyFromEnvironment = preferencesModel.openAIKeyFromEnvironment ?? false;
    this.models = preferencesModel.models?.length ? preferencesModel.models : [...DEFAULT_MODELS];
    // Validate the selection against the available models; fall back to the
    // first entry (replaces the old enum validation).
    this.selectedModel = resolveSelectedModel(this.models, preferencesModel.selectedModel);
    this.mcpEnabled = preferencesModel.mcpEnabled;
    this.mcpConfiguration = preferencesModel.mcpConfiguration;
    this.secretsRequireApproval = preferencesModel.secretsRequireApproval ?? true;
    this.podLogsRequireApproval = preferencesModel.podLogsRequireApproval ?? true;
    this.podLogsTailLines =
      typeof preferencesModel.podLogsTailLines === "number" && preferencesModel.podLogsTailLines > 0
        ? preferencesModel.podLogsTailLines
        : DEFAULT_POD_LOGS_TAIL_LINES;
    this.customAgentRules = preferencesModel.customAgentRules ?? "";
    this.basePromptEnabled = preferencesModel.basePromptEnabled ?? false;
    this.basePrompt = preferencesModel.basePrompt ?? "";
    this.yoloModeEnabled = preferencesModel.yoloModeEnabled ?? false;
    this.sessionCostLimit = preferencesModel.sessionCostLimit ?? DEFAULT_SESSION_COST_LIMIT;
    this.promptShortcuts = preferencesModel.promptShortcuts ?? "[]";
    this.keepBuiltinShortcuts = preferencesModel.keepBuiltinShortcuts ?? true;
    // For good: the mode does not come back when the preference is turned on again.
    if (!this.yoloModeEnabled && this.temporaryMode === "yolo") {
      this.temporaryMode = null;
    }
  }

  toJSON(): PreferencesModel {
    // `models` is an observable array; the host persists this value by sending
    // it over IPC, which structure-clones it. A live MobX proxy cannot be
    // cloned ("An object could not be cloned"), so convert it to a plain array.
    // `toJS` must be applied to the observable itself: it is a no-op on a plain
    // wrapper object and does not recurse into non-observables.
    return {
      openAIKey: this.openAIKey,
      openAIBaseUrl: this.openAIBaseUrl,
      openAIReasoningEffort: this.openAIReasoningEffort,
      disableThinking: this.disableThinking,
      aiProxyPort: this.aiProxyPort,
      aiProxyToken: null,
      openAIKeySaved: this.openAIKeySaved,
      openAIKeyFromEnvironment: this.openAIKeyFromEnvironment,
      selectedModel: this.selectedModel,
      models: toJS(this.models),
      mcpEnabled: this.mcpEnabled,
      mcpConfiguration: this.mcpConfiguration,
      secretsRequireApproval: this.secretsRequireApproval,
      podLogsRequireApproval: this.podLogsRequireApproval,
      podLogsTailLines: this.podLogsTailLines,
      customAgentRules: this.customAgentRules,
      basePromptEnabled: this.basePromptEnabled,
      basePrompt: this.basePrompt,
      yoloModeEnabled: this.yoloModeEnabled,
      sessionCostLimit: this.sessionCostLimit,
      promptShortcuts: this.promptShortcuts,
      keepBuiltinShortcuts: this.keepBuiltinShortcuts,
    };
  }
}
