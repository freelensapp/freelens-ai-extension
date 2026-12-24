import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BRIDGE_CONNECTION_CHANNEL } from "../../../common/bridge/connection";
import { BRIDGE_TOKEN_HEADER, BridgeRoute } from "../../../common/bridge/protocol";
import { PreferencesStore } from "../../../common/store";
import { getFromBridge } from "./bridge-client";
import { BridgeIpc } from "./bridge-ipc";

import type { Renderer } from "@freelensapp/extensions";

const sentRequests = () =>
  vi.mocked(fetch).mock.calls.map(([url, init]) => ({
    port: new URL(String(url)).port,
    token: new Headers(init?.headers).get(BRIDGE_TOKEN_HEADER),
  }));

let invoke: ReturnType<typeof vi.mocked<BridgeIpc["invoke"]>>;

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}")),
  );
  invoke = vi.mocked(BridgeIpc.createInstance({} as Renderer.LensExtension).invoke);
  PreferencesStore.getInstanceOrCreate<PreferencesStore>().aiProxyPort = 4321;
});

afterEach(() => {
  vi.unstubAllGlobals();
  BridgeIpc.resetInstance();
  PreferencesStore.resetInstance();
});

describe("getFromBridge", () => {
  it("asks main for the connection of every request, so it reaches the bridge of a reload", async () => {
    invoke.mockResolvedValueOnce({ port: 4321, token: "first" }).mockResolvedValueOnce({ port: 4322, token: "second" });

    await getFromBridge(BridgeRoute.modelPricing);
    await getFromBridge(BridgeRoute.modelPricing);

    expect(invoke).toHaveBeenCalledWith(BRIDGE_CONNECTION_CHANNEL);
    expect(sentRequests()).toEqual([
      { port: "4321", token: "first" },
      { port: "4322", token: "second" },
    ]);
  });

  it("sends nothing when main refuses the frame", async () => {
    invoke.mockResolvedValue(null);

    await expect(getFromBridge(BridgeRoute.modelPricing)).rejects.toThrow("refused the connection");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks nothing while no bridge is up", async () => {
    PreferencesStore.getInstanceOrCreate<PreferencesStore>().aiProxyPort = null;

    await expect(getFromBridge(BridgeRoute.modelPricing)).rejects.toThrow("not ready yet");
    expect(invoke).not.toHaveBeenCalled();
  });
});
