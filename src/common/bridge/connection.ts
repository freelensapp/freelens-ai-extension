/**
 * The IPC channel on which a cluster frame asks main for the
 * {@link BridgeConnection}. Main answers a cluster frame only, and `null` to
 * any other frame.
 */
export const BRIDGE_CONNECTION_CHANNEL = "bridge-connection";

/** What a request to the bridge needs. */
export interface BridgeConnection {
  port: number;
  token: string;
}
