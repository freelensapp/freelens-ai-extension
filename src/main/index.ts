import { randomBytes } from "node:crypto";
import { Common, Main } from "@freelensapp/extensions";
import { AIProviders, providerBaseUrl } from "../common/provider/ai-models";
import { AgentStateStore, ChatSessionStore, PreferencesStore } from "../common/store";
import { AgentRuntime } from "./agents/agent-runtime";
import { BridgeIpc } from "./bridge/ipc";
import { createBridgeRoutes } from "./bridge/routes";
import { type BridgeServer, startBridgeServer } from "./bridge/server";
import { environmentKeyVariables, prepareApiKeys, resolveApiKey } from "./provider/api-keys";
import { resolveContextSize } from "./provider/context-size";
import { ModelDiscoveryIpc } from "./provider/model-discovery";
import { fetchModelPricing } from "./provider/model-pricing-provider";
import { useModelProvider } from "./provider/model-provider";

export default class LensExtensionAiMain extends Main.LensExtension {
  private readonly credentials = Common.Credentials.forExtension(this);
  private bridge: BridgeServer | null = null;
  private runtime: AgentRuntime | null = null;

  async onActivate() {
    const preferencesStore = PreferencesStore.getInstanceOrCreate<PreferencesStore>();

    preferencesStore.loadExtension(this);

    // Owns the on-disk file for the stored conversations of the agents, which
    // the agents read and write here in main, so the agent can restore its
    // conversation after a restart.
    AgentStateStore.getInstanceOrCreate<AgentStateStore>().loadExtension(this);

    // Owns the on-disk file for the persisted chat transcript and conversation
    // id. The main process must load it so the renderer receives the persisted
    // value over IPC and the chat HTML can be restored after a restart.
    ChatSessionStore.getInstanceOrCreate<ChatSessionStore>().loadExtension(this);

    // The renderer has no environment of its own; it learns from the store
    // which providers have a key there, never the key.
    preferencesStore.environmentKeys = environmentKeyVariables();

    // Not awaited: the secret store may ask the user for the access first, and
    // the chat must not wait for that. It logs its own failure, and a request
    // sent meanwhile waits in the host's queue of the credentials.
    void prepareApiKeys(this.credentials, preferencesStore);

    ModelDiscoveryIpc.createInstance(this).serve(this.credentials, preferencesStore);

    // A fresh shared secret for this launch, required on every bridge request,
    // so a local process that learns the port cannot drive the agents with the
    // user's API key.
    const token = randomBytes(32).toString("hex");
    preferencesStore.aiProxyPort = null;

    const runtime = new AgentRuntime(
      { name: this.name, version: this.version },
      () => useModelProvider(this.credentials).getModel(),
      undefined,
      (load) =>
        resolveContextSize({
          preferences: preferencesStore,
          getApiKey: () => resolveApiKey(this.credentials, AIProviders.OPEN_AI),
          fetch: Main.Util.fetch,
          load,
        }),
    );
    this.runtime = runtime;
    this.bridge = await startBridgeServer({
      token,
      routes: createBridgeRoutes({
        runtime,
        fetchModelPricing: async () =>
          fetchModelPricing({
            models: preferencesStore.offeredModels,
            openAIBaseUrl: providerBaseUrl(preferencesStore, AIProviders.OPEN_AI),
            // The public price list needs no key.
            apiKey: await resolveApiKey(this.credentials, AIProviders.OPEN_AI).catch(() => undefined),
            fetch: Main.Util.fetch,
          }),
      }),
    });
    // The handler is in place before the port reaches the frames, which ask for
    // the token as soon as they see it. They ask for every request, so after a
    // reload they reach the new bridge without reopening the page.
    BridgeIpc.createInstance(this).serveConnection({ port: this.bridge.port, token });
    preferencesStore.aiProxyPort = this.bridge.port;
  }

  async onDeactivate() {
    // Cancels every open run, so a reload leaves exactly one bridge bound.
    const bridge = this.bridge;
    this.bridge = null;
    PreferencesStore.getInstanceOrCreate<PreferencesStore>().aiProxyPort = null;
    await bridge?.close();
    // Stops the MCP servers, kubectl and helm, so a reload leaves no process
    // behind.
    const runtime = this.runtime;
    this.runtime = null;
    await runtime?.dispose();
  }
}
