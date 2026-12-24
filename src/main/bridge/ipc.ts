import { Main } from "@freelensapp/extensions";
import { BRIDGE_CONNECTION_CHANNEL, type BridgeConnection } from "../../common/bridge/connection";
import useLog from "../utils/logger";

// Freelens serves its root frame from `https://renderer.freelens.app:<port>`
// and each cluster frame from `https://<clusterId>.renderer.freelens.app:<port>`,
// names that only its own Chromium resolves. The chat, the only client of the
// bridge, runs in the cluster frames, so the root frame is left out on purpose.
const CLUSTER_FRAME_ORIGIN = /^https:\/\/[a-z0-9_-]+\.renderer\.freelens\.app(?::\d{1,5})?$/;

/**
 * The part of Electron's `IpcMainInvokeEvent` that the handler reads.
 * `senderFrame` is set by Electron, not by the page, so its origin is the
 * frame's own.
 */
interface InvokeEvent {
  readonly senderFrame: { readonly origin: string } | null;
}

/** The connection for the frame that asked: a cluster frame gets it, any other frame `null`. */
export const connectionForFrame = (event: InvokeEvent, connection: BridgeConnection): BridgeConnection | null => {
  const origin = event.senderFrame?.origin;
  if (!origin || !CLUSTER_FRAME_ORIGIN.test(origin)) {
    useLog("BridgeIpc").log.warn(`Refused the bridge connection to a frame of the origin ${origin ?? "(none)"}`);
    return null;
  }
  return connection;
};

/**
 * Hands the port and the token of the bridge to the cluster frames, in memory,
 * on request. The host removes the handler when the extension is deactivated.
 */
export class BridgeIpc extends Main.Ipc {
  serveConnection(connection: BridgeConnection): void {
    this.handle(BRIDGE_CONNECTION_CHANNEL, (event: InvokeEvent) => connectionForFrame(event, connection));
  }
}
