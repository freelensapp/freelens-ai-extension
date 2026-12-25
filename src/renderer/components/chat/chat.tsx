import { useApplicationStatusStore } from "../../context/application-context";
import { Composer } from "../composer";
import { Message } from "../message";
import styles from "./chat.module.scss";
import { useChatHook } from "./chat-hook";

export const Chat = () => {
  const { chatMessages, isLoading } = useApplicationStatusStore();
  const { transcriptRef, contentRef, atEnd, onScroll, jumpToEnd } = useChatHook();

  return (
    <div className={styles.chat}>
      <div className={styles.transcriptWrap}>
        <div className={styles.transcript} ref={transcriptRef} onScroll={onScroll}>
          <div className={styles.transcriptContent} ref={contentRef}>
            {chatMessages.map((message) => (
              <Message key={message.messageId} message={message} />
            ))}
            {isLoading && (
              <div className={styles.thinking} role="status" aria-label="Thinking">
                <span />
                <span />
                <span />
              </div>
            )}
          </div>
        </div>
        {!atEnd && (
          <button type="button" className={styles.jumpButton} onClick={jumpToEnd}>
            Jump to latest
          </button>
        )}
      </div>
      <Composer />
    </div>
  );
};
