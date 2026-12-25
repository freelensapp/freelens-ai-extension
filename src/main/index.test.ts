import { Common } from "@freelensapp/extensions";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BRIDGE_TOKEN_HEADER, BridgeRoute } from "../common/bridge/protocol";
import { AIProviders, PROVIDERS } from "../common/provider/ai-models";
import { PreferencesStore } from "../common/store";
import { BridgeIpc } from "./bridge/ipc";
import LensExtensionAiMain from "./index";
import { McpClients } from "./mcp/mcp-clients";
import { ModelDiscoveryIpc } from "./provider/model-discovery";

import type { BridgeConnection } from "../common/bridge/connection";

// The lifecycle methods are protected in the host's declaration; the host
// calls them, and so does this test.
interface Lifecycle {
  onActivate(): Promise<void>;
  onDeactivate(): Promise<void>;
}

const preferences = () => PreferencesStore.getInstanceOrCreate<PreferencesStore>();

const callTools = (port: number | null, token: string | null) =>
  fetch(`http://127.0.0.1:${port}${BridgeRoute.tools}?clusterId=cluster-a`, {
    headers: token ? { [BRIDGE_TOKEN_HEADER]: token } : {},
  });

// Asks main for the bridge's connection as a cluster frame does.
const requestConnection = (origin = "https://cluster-a.renderer.freelens.app:9443"): BridgeConnection => {
  const [, handler] = vi.mocked(BridgeIpc.getInstance().handle).mock.lastCall ?? [];
  return handler?.({ senderFrame: { origin } } as never);
};

let extensions: Lifecycle[] = [];

const activate = async () => {
  // The stubbed base class reads nothing of the installed extension.
  const installed = {} as ConstructorParameters<typeof LensExtensionAiMain>[0];
  const extension = new LensExtensionAiMain(installed) as unknown as Lifecycle;
  extensions.push(extension);
  // The host drops the IPC instance of the extension when it is deactivated.
  BridgeIpc.resetInstance();
  ModelDiscoveryIpc.resetInstance();
  await extension.onActivate();
  return extension;
};

beforeEach(() => {
  PreferencesStore.resetInstance();
  vi.stubEnv("OPENAI_API_KEY", "");
});

afterEach(async () => {
  for (const extension of extensions) {
    await extension.onDeactivate();
  }
  extensions = [];
  vi.unstubAllEnvs();
});

describe("LensExtensionAiMain", () => {
  it("starts the bridge on activation and hands its token to the cluster frames only", async () => {
    await activate();
    const { port, token } = requestConnection();

    expect(preferences().aiProxyPort).toBe(port);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect((await callTools(port, null)).status).toBe(401);
    expect((await callTools(port, token)).status).toBe(200);
    expect(requestConnection("https://renderer.freelens.app:9443")).toBeNull();
  });

  it("keeps the token out of the store, which the host writes to disk", async () => {
    await activate();
    const { token } = requestConnection();

    expect(preferences().toJSON().aiProxyToken).toBeNull();
    expect(JSON.stringify(preferences().toJSON())).not.toContain(token);
  });

  it("closes the bridge on deactivation", async () => {
    const extension = await activate();
    const { port, token } = requestConnection();

    await extension.onDeactivate();

    expect(preferences().aiProxyPort).toBeNull();
    await expect(callTools(port, token)).rejects.toThrow();
  });

  it("stops the MCP servers on deactivation", async () => {
    const closeAll = vi.spyOn(McpClients.prototype, "closeAll");
    const extension = await activate();

    await extension.onDeactivate();

    expect(closeAll).toHaveBeenCalledOnce();
    closeAll.mockRestore();
  });

  it("leaves exactly one bridge bound after a reload, with a new port and token", async () => {
    const first = await activate();
    const old = requestConnection();
    await first.onDeactivate();

    await activate();

    const current = requestConnection();
    expect(current.token).not.toBe(old.token);
    expect((await callTools(current.port, current.token)).status).toBe(200);
    expect((await callTools(current.port, old.token)).status).toBe(401);
    // The system may hand the old port out again; only when it did not, nothing
    // listens there any more.
    if (current.port !== old.port) {
      await expect(callTools(old.port, old.token)).rejects.toThrow();
    }
  });

  it("moves the key of an earlier version out of the store on activation", async () => {
    preferences().openAIKey = "sk-from-the-file";

    const extension = await activate();

    await vi.waitFor(() => expect(preferences().toJSON().savedKeys).toEqual([AIProviders.OPEN_AI]));
    expect(JSON.stringify(preferences().toJSON())).not.toContain("sk-from-the-file");
    const credentials = Common.Credentials.forExtension(extension as unknown as Common.LensExtension);
    expect(await credentials.get(PROVIDERS[AIProviders.OPEN_AI].credential)).toBe("sk-from-the-file");
  });

  it("tells the renderer which variable has a key, never the key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-from-environment");

    await activate();

    expect(preferences().toJSON().environmentKeys).toMatchObject({ [AIProviders.OPEN_AI]: "OPENAI_API_KEY" });
    expect(JSON.stringify(preferences().toJSON())).not.toContain("sk-from-environment");
  });
});
