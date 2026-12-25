import { Renderer } from "@freelensapp/extensions";
import { useState } from "react";
import { CodeBlock } from "../code-block";
import { CopyButton } from "../code-block/copy-button";
import { MarkdownViewer } from "../markdown-viewer";
import styles from "./approval-card.module.scss";

import type { MessageObject } from "../../../common/objects/message-object";

const {
  Component: { Icon },
} = Renderer;

export interface ApprovalCardProps {
  request: MessageObject;
  onAnswer: (approved: boolean) => void;
}

// The class of a line of a unified diff: the header of the files is not a change.
const diffLineClass = (line: string) => {
  if (line.startsWith("+") && !line.startsWith("+++")) return styles.added;
  if (line.startsWith("-") && !line.startsWith("---")) return styles.removed;
  if (line.startsWith("@@")) return styles.hunk;
  return undefined;
};

const DiffBlock = ({ diff }: { diff: string }) => (
  <div className={styles.diffWrap}>
    <CopyButton text={diff} className={styles.diffCopy} />
    <pre className={styles.diff}>
      {diff.split("\n").map((line, index) => (
        <span key={`${index}-${line}`} className={diffLineClass(line)}>
          {line}
          {"\n"}
        </span>
      ))}
    </pre>
  </div>
);

const ActionDetails = ({ request }: { request: MessageObject }) => {
  const { text, actionDetails, resources, diff, hidesSecret } = request;
  if (!actionDetails) {
    // A transcript of an earlier version.
    return (
      <div className={styles.section}>
        <MarkdownViewer content={text} />
      </div>
    );
  }
  return (
    <div className={styles.section}>
      <div className={styles.sectionLabel}>Action details</div>
      {diff ? <DiffBlock diff={diff} /> : <CodeBlock language="yaml">{actionDetails}</CodeBlock>}
      {resources && (
        <details className={styles.backup}>
          <summary className={styles.backupSummary}>
            {hidesSecret ? "Current resource (without the values)" : "Current resource (backup)"}
          </summary>
          <CodeBlock language="yaml">{resources}</CodeBlock>
        </details>
      )}
      {hidesSecret && (
        <div className={styles.note}>The values of the Secret are hidden here. The call uses the real ones.</div>
      )}
    </div>
  );
};

const decisionTag = ({ approved, automatic }: MessageObject) => {
  if (automatic) return { label: "Auto-approved", className: styles.neutralTag };
  return approved
    ? { label: "Approved", className: styles.approvedTag }
    : { label: "Denied", className: styles.deniedTag };
};

/**
 * A tool call that waits on the user's approval, in the transcript where the
 * agent asked. Once decided it is a line that unfolds to the same details.
 */
export const ApprovalCard = ({ request, onAnswer }: ApprovalCardProps) => {
  const [expanded, setExpanded] = useState(false);
  const pending = request.approved === null || request.approved === undefined;

  if (!pending) {
    const tag = decisionTag(request);
    return (
      <div className={`${styles.card} ${styles.resolved}`}>
        <button
          type="button"
          className={styles.resolvedSummary}
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
        >
          <span className={tag.className}>{tag.label}</span>
          <span className={styles.resolvedTitle}>{request.action}</span>
        </button>
        {expanded && <ActionDetails request={request} />}
      </div>
    );
  }

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <Icon material="warning" small className={styles.warnIcon} />
        <span>{request.action}</span>
      </div>
      <ActionDetails request={request} />
      <div className={styles.buttons}>
        <button type="button" className={styles.approve} onClick={() => onAnswer(true)}>
          Approve
        </button>
        <button type="button" className={styles.deny} onClick={() => onAnswer(false)}>
          Deny
        </button>
      </div>
    </div>
  );
};
