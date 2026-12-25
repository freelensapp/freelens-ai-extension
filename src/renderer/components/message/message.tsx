import { useState } from "react";
import { MessageType } from "../../../common/objects/message-type";
import useChatService from "../../business/service/chat-service";
import { ApprovalCard } from "../approval-card";
import { MarkdownViewer } from "../markdown-viewer";
import styles from "./message.module.scss";

import type { MessageObject } from "../../../common/objects/message-object";

export interface MessageProps {
  message: MessageObject;
}

// Open while there is nothing else to read, and folded once the answer starts,
// until the user decides.
const Reasoning = ({ text, hasAnswer }: { text: string; hasAnswer: boolean }) => {
  const [chosen, setChosen] = useState<boolean>();
  const open = chosen ?? !hasAnswer;
  return (
    <details
      className={styles.reasoning}
      open={open}
      onToggle={({ currentTarget }) => {
        if (currentTarget.open !== open) setChosen(currentTarget.open);
      }}
    >
      <summary className={styles.reasoningSummary}>Reasoning</summary>
      <div className={styles.reasoningBody}>{text}</div>
    </details>
  );
};

export const Message = ({ message }: MessageProps) => {
  const chatService = useChatService();

  if (message.sent) {
    return <div className={styles.userBubble}>{message.text}</div>;
  }
  if (message.type === MessageType.INTERRUPT) {
    return (
      <ApprovalCard
        request={message}
        onAnswer={(approved) => {
          chatService.changeInterruptStatus(message.messageId, approved);
          chatService.resumeInterrupt(approved ? "yes" : "no", message.approvalId);
        }}
      />
    );
  }
  if (message.error) {
    return (
      <div className={styles.errorItem}>
        <MarkdownViewer content={message.text} />
        {message.retryContext && (
          <button type="button" className={styles.retryButton} onClick={() => chatService.retry(message)}>
            Retry
          </button>
        )}
      </div>
    );
  }
  if (message.notice) {
    return <div className={styles.notice}>{message.text}</div>;
  }
  return (
    <div className={styles.answer}>
      {message.reasoning && <Reasoning text={message.reasoning} hasAnswer={message.text.trim().length > 0} />}
      <MarkdownViewer content={message.text} />
    </div>
  );
};
