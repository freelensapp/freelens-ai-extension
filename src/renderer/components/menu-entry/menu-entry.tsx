import { type Common, Renderer } from "@freelensapp/extensions";
import { askDialog } from "../ask-dialog/ask-state";
import { FreeLensAiIcon } from "../freelens-ai-icon";

import type { AskTarget } from "../../../common/chat/ask";

const {
  Component: { MenuItem },
} = Renderer;

type KubeObject = Renderer.K8sApi.KubeObject;

export const objectTarget = ({ apiVersion, kind, metadata }: KubeObject): AskTarget => ({
  object: { apiVersion, kind, namespace: metadata.namespace, name: metadata.name },
});

/** An event is about its object; one without a message gives nothing to ask about. */
export const eventTarget = ({ message, reason, involvedObject }: Renderer.K8sApi.KubeEvent): AskTarget | undefined => {
  if (!message) return undefined;
  const { apiVersion, kind, namespace, name } = involvedObject;
  return { object: { apiVersion, kind, namespace, name }, event: { reason, message } };
};

/** The "Ask AI" item in the menu of an object, an icon in the toolbar of its details. */
export const createMenuEntry =
  <K extends KubeObject>(targetOf: (object: K) => AskTarget | undefined) =>
  ({ object, toolbar }: Common.Types.KubeObjectMenuItemProps<K>) => {
    const target = targetOf(object);
    if (!target) return null;
    return (
      <MenuItem onClick={() => askDialog.open(target)}>
        <FreeLensAiIcon interactive={toolbar} tooltip={toolbar ? "Ask AI" : undefined} />
        <span className="title">Ask AI</span>
      </MenuItem>
    );
  };
