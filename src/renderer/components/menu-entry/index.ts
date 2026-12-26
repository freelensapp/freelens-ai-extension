import { Renderer } from "@freelensapp/extensions";
import { builtInKinds } from "./built-in-kinds";
import { customResources } from "./custom-resources";
import { createMenuEntry, eventTarget, objectTarget } from "./menu-entry";

const { menuItemFor, KubeEvent } = Renderer.K8sApi;

export const askMenuItems = [
  menuItemFor(KubeEvent, { MenuItem: createMenuEntry(eventTarget) }),
  ...builtInKinds.map(([kubeObjectClass, apiVersions]) =>
    menuItemFor(kubeObjectClass, { MenuItem: createMenuEntry(objectTarget), apiVersions }),
  ),
  // The host has no model class for a custom resource, so `menuItemFor` has nothing to take the kind from.
  ...customResources.map((resource) => ({ ...resource, components: { MenuItem: createMenuEntry(objectTarget) } })),
];
