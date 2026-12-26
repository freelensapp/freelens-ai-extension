import { observer } from "mobx-react";
import { MessageType } from "../../../common/objects/message-type";
import { getActiveClusterId } from "../../business/cluster/active-cluster";
import { getChatSession } from "../../business/service/chat-session";
import { FreeLensAiIcon } from "./free-lens-ai-icon";

import type { Common } from "@freelensapp/extensions";

/** The icon of a chat in the dock, which shows a run in progress and an approval that waits. */
export const ChatTabIcon = observer(({ tabId }: Common.Types.DockTabIconProps) => {
  const session = tabId ? getChatSession(getActiveClusterId(), tabId) : undefined;
  const last = session?.messages.at(-1);
  const waits = last?.type === MessageType.INTERRUPT && typeof last.approved !== "boolean";
  const color = waits ? "var(--colorWarning)" : session?.busy ? "var(--colorInfo)" : undefined;
  return (
    <span style={{ color }} title={waits ? "Waits for your approval" : undefined}>
      <FreeLensAiIcon />
    </span>
  );
});
