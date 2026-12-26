import { Chat } from "../../components/chat";
import { ApplicationContextProvider } from "../../context/application-context";
import styles from "./main-page.module.scss";

import type { Renderer } from "@freelensapp/extensions";

export interface MainPageProps {
  // The extension instance, handed over by the registration, which opens the
  // extension's preferences from the chat.
  extension: Renderer.LensExtension;
  // The dock tab the chat is in; none on the page.
  tabId?: string;
}

export const MainPage = ({ extension, tabId }: MainPageProps) => {
  return (
    <ApplicationContextProvider extension={extension} tabId={tabId}>
      <div className={styles.aiExtensionMainPage}>
        <Chat />
      </div>
    </ApplicationContextProvider>
  );
};
