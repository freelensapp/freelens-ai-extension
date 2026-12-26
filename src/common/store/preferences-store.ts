import { Common } from "@freelensapp/extensions";
import { makeObservable, observable, toJS } from "mobx";
import { AIProviders, type CustomModel, PROVIDERS } from "../provider/ai-models";

import type { PermissionMode } from "../agent/permission-mode";
import type { MessageObject } from "../objects/message-object";

const DEFAULT_OPENAI_BASE_URL = PROVIDERS[AIProviders.OPEN_AI].defaultBaseUrl;
const DEFAULT_ANTHROPIC_BASE_URL = PROVIDERS[AIProviders.ANTHROPIC].defaultBaseUrl;
const DEFAULT_GOOGLE_BASE_URL = PROVIDERS[AIProviders.GOOGLE].defaultBaseUrl;
// The one that an earlier version had, so that its users find their settings.
const DEFAULT_ACTIVE_PROVIDER = AIProviders.OPEN_AI;

export interface PreferencesModel {
  /**
   * Empty, but for a key that an earlier version saved here in clear text,
   * until main has moved it into the credentials. It stays in the model so that
   * the saved value is overwritten: the host saves each key of the model and
   * never deletes one that it no longer gets.
   */
  openAIKey: string;
  openAIBaseUrl: string;
  anthropicBaseUrl: string;
  googleBaseUrl: string;
  activeProvider: AIProviders | null;
  openAIReasoningEffort: string;
  disableThinking: boolean;
  openAIContextSize: number;
  aiProxyPort: number | null;
  /** Always null. Kept in the model for the reason of `openAIKey`: an earlier version saved the token here. */
  aiProxyToken: null;
  savedKeys: AIProviders[];
  environmentKeys: Partial<Record<AIProviders, string>>;
  /** Only in a file of an earlier version, which knew one provider: its selected model. */
  selectedModel?: string;
  /** Not in the defaults, or a file of an earlier version would seem to have it. */
  selectedModels?: Partial<Record<AIProviders, string>>;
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
  // version left in the file, for main to move (src/main/provider/api-keys.ts).
  openAIKey: string = "";
  openAIBaseUrl: string = DEFAULT_OPENAI_BASE_URL;
  anthropicBaseUrl: string = DEFAULT_ANTHROPIC_BASE_URL;
  googleBaseUrl: string = DEFAULT_GOOGLE_BASE_URL;
  // The one provider in use, null for none. The preferences show its fields and models
  // only, and the chat its models only; the others keep their key, URL and models.
  activeProvider: AIProviders | null = DEFAULT_ACTIVE_PROVIDER;
  // The effort of the chat, for the models of every provider that take one (reasoning-effort.ts), empty
  // for the default. The name is the one that saved files have.
  openAIReasoningEffort: string = "";
  disableThinking: boolean = false;
  // The context, in tokens, of the models behind the user's own base URL of the OpenAI
  // provider; 0 when the user left it to the extension.
  openAIContextSize: number = 0;
  // Port of the local bridge to the agents in main (src/main/bridge/), null
  // while it is not running. Written by main on activation. The token is not
  // here, since the host writes the store to disk: a cluster frame asks main for
  // it over IPC (src/common/bridge/connection.ts).
  aiProxyPort: number | null = null;
  // The providers with a key in the extension's credentials. Set by main on
  // activation and by the preferences page, which saves and removes the keys.
  savedKeys: AIProviders[] = [];
  // The environment variable of main that has the key, of each provider that has
  // one there. Set by main on activation, so the renderer can tell whether a key
  // is available without ever receiving the key itself.
  environmentKeys: Partial<Record<AIProviders, string>> = {};
  // The name of the model last selected of each provider. Read `selection`, which
  // knows whether it is still there.
  selectedModels: Partial<Record<AIProviders, string>> = {};
  // Empty until the user adds one: a list in the code would be out of date soon.
  models: CustomModel[] = [];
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
        anthropicBaseUrl: DEFAULT_ANTHROPIC_BASE_URL,
        googleBaseUrl: DEFAULT_GOOGLE_BASE_URL,
        activeProvider: DEFAULT_ACTIVE_PROVIDER,
        openAIReasoningEffort: "",
        disableThinking: false,
        openAIContextSize: 0,
        aiProxyPort: null,
        aiProxyToken: null,
        savedKeys: [],
        environmentKeys: {},
        models: [],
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
      anthropicBaseUrl: observable,
      googleBaseUrl: observable,
      activeProvider: observable,
      openAIReasoningEffort: observable,
      disableThinking: observable,
      openAIContextSize: observable,
      aiProxyPort: observable,
      savedKeys: observable,
      environmentKeys: observable,
      selectedModels: observable,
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

  /** The models of the active provider. */
  get offeredModels(): CustomModel[] {
    return this.models.filter(({ provider }) => provider === this.activeProvider);
  }

  /** The selected model of the active provider: its first one when none was selected or that one is gone. */
  get selection(): CustomModel | undefined {
    const selected = this.activeProvider && this.selectedModels[this.activeProvider];
    return this.offeredModels.find(({ name }) => name === selected) ?? this.offeredModels[0];
  }

  selectModel({ provider, name }: CustomModel) {
    this.selectedModels = { ...this.selectedModels, [provider]: name };
  }

  async updateMcpConfiguration(newMcpConfiguration: string) {
    this.mcpConfiguration = newMcpConfiguration;
  }

  fromStore(preferencesModel: PreferencesModel): void {
    this.openAIKey = preferencesModel.openAIKey ?? "";
    this.openAIBaseUrl = preferencesModel.openAIBaseUrl || DEFAULT_OPENAI_BASE_URL;
    this.anthropicBaseUrl = preferencesModel.anthropicBaseUrl || DEFAULT_ANTHROPIC_BASE_URL;
    this.googleBaseUrl = preferencesModel.googleBaseUrl || DEFAULT_GOOGLE_BASE_URL;
    // `null` is a choice of the user, `undefined` a file of an earlier version.
    const { activeProvider = DEFAULT_ACTIVE_PROVIDER } = preferencesModel;
    this.activeProvider = activeProvider && PROVIDERS[activeProvider] ? activeProvider : null;
    this.openAIReasoningEffort = preferencesModel.openAIReasoningEffort ?? "";
    this.disableThinking = preferencesModel.disableThinking ?? false;
    this.openAIContextSize = preferencesModel.openAIContextSize ?? 0;
    this.aiProxyPort = preferencesModel.aiProxyPort ?? null;
    this.savedKeys = preferencesModel.savedKeys ?? [];
    this.environmentKeys = preferencesModel.environmentKeys ?? {};
    this.models = preferencesModel.models ?? [];
    this.selectedModels = preferencesModel.selectedModels ?? { [AIProviders.OPEN_AI]: preferencesModel.selectedModel };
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
    // `models` and the keys are observable; the host persists this value by sending
    // it over IPC, which structure-clones it. A live MobX proxy cannot be
    // cloned ("An object could not be cloned"), so convert it to a plain array.
    // `toJS` must be applied to the observable itself: it is a no-op on a plain
    // wrapper object and does not recurse into non-observables.
    return {
      openAIKey: this.openAIKey,
      openAIBaseUrl: this.openAIBaseUrl,
      anthropicBaseUrl: this.anthropicBaseUrl,
      googleBaseUrl: this.googleBaseUrl,
      activeProvider: this.activeProvider,
      openAIReasoningEffort: this.openAIReasoningEffort,
      disableThinking: this.disableThinking,
      openAIContextSize: this.openAIContextSize,
      aiProxyPort: this.aiProxyPort,
      aiProxyToken: null,
      savedKeys: toJS(this.savedKeys),
      environmentKeys: toJS(this.environmentKeys),
      selectedModels: toJS(this.selectedModels),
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
