import { Renderer } from "@freelensapp/extensions";

import type { NamespaceView } from "../../../common/bridge/protocol";

/**
 * The namespace filter of this cluster frame, sent with every run, as main does
 * not have it. With nothing selected the store gives every namespace as
 * selected.
 */
export function getNamespaceView(): NamespaceView {
  const { namespaceStore } = Renderer.K8sApi;
  return {
    listed: [...namespaceStore.allowedNamespaces],
    selected: namespaceStore.areAllSelectedImplicitly ? [] : [...namespaceStore.contextNamespaces],
  };
}
