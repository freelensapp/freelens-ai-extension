import { Renderer } from "@freelensapp/extensions";
import { BRIDGE_CONNECTION_CHANNEL, type BridgeConnection } from "../../../common/bridge/connection";

/** The renderer's side of the handoff of the bridge's token (see src/main/bridge/ipc.ts). */
export class BridgeIpc extends Renderer.Ipc {
  /** The port and the token of the bridge, or `null` when main refuses this frame. */
  async requestConnection(): Promise<BridgeConnection | null> {
    return ((await this.invoke(BRIDGE_CONNECTION_CHANNEL)) as BridgeConnection | null | undefined) ?? null;
  }
}
