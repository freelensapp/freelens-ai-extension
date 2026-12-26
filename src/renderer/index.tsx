/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Renderer } from "@freelensapp/extensions";
import { computed } from "mobx";
import { ChatSessionStore, PreferencesStore } from "../common/store";
import { BridgeIpc } from "./business/bridge/bridge-ipc";
import { ModelDiscoveryIpc } from "./business/provider/model-discovery-ipc";
import { AskDialog } from "./components/ask-dialog";
import { FreeLensAiIcon } from "./components/freelens-ai-icon";
import { askMenuItems } from "./components/menu-entry";
import { MAIN_PAGE_ID } from "./navigation/pages";
import { MainPage } from "./pages/main";
import { PreferencesPage } from "./pages/preferences";

export default class FreeLensAIRenderer extends Renderer.LensExtension {
  async onActivate() {
    // The bridge's port, written by main, is read from here too; the token comes
    // over IPC.
    BridgeIpc.createInstance(this);
    ModelDiscoveryIpc.createInstance(this);
    PreferencesStore.getInstanceOrCreate<PreferencesStore>().loadExtension(this);
    // The agents' checkpointer state (AgentStateStore) is main's alone: the
    // agents run there.
    // Durable, host-managed storage for the rendered chat transcript and
    // conversation id, so the chat HTML survives an application restart.
    ChatSessionStore.getInstanceOrCreate<ChatSessionStore>().loadExtension(this);
  }

  clusterPages = [
    {
      id: MAIN_PAGE_ID,
      components: {
        Page: () => <MainPage extension={this} />,
      },
    },
  ];

  clusterPageMenus = [
    {
      id: "ai-extension",
      title: "Freelens AI",
      target: { pageId: MAIN_PAGE_ID },
      components: {
        Icon: FreeLensAiIcon,
      },
    },
  ];

  appPreferences = [
    {
      title: "Freelens AI Settings",
      components: {
        Input: () => <PreferencesPage extension={this} />,
        Hint: () => <span></span>,
      },
    },
  ];

  // The dialog of the "Ask AI" menu items, over whatever page the menu is on.
  clusterFrameComponents = [
    {
      id: "freelens-ai-ask-dialog",
      Component: () => <AskDialog navigate={() => void this.navigate(MAIN_PAGE_ID)} />,
      shouldRender: computed(() => true),
    },
  ];

  kubeObjectMenuItems = askMenuItems;
}
