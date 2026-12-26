import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { useEffect, useState } from "react";
import { type ContextPartName, contextUsage } from "../../../common/service/context-usage";
import { COMPACTION_THRESHOLD } from "../../../common/service/session-compaction";
import useChatService from "../../business/service/chat-service";
import { useApplicationStatusStore } from "../../context/application-context";
import { Dialog } from "../dialog";
import { toolTitle } from "../tool-line";
import { DialogRow, formatShare, formatTokens } from "./dialog-row";
import styles from "./dialogs.module.scss";

import type { ContextResponse } from "../../../common/bridge/protocol";

const {
  Component: { Button },
} = Renderer;

// The colours of the same dialog of freelens-for-claude-extension.
const PARTS: Record<ContextPartName, { label: string; color: string }> = {
  instructions: { label: "Instructions of the agent", color: "#d4a13a" },
  tools: { label: "Definitions of the tools", color: "#c9704b" },
  summary: { label: "Summary of the earlier conversation", color: "#7a828c" },
  prompts: { label: "Your messages", color: "#4f8fd0" },
  answers: { label: "Answers", color: "#3f9e7c" },
  toolCalls: { label: "Tool calls", color: "#9b72cf" },
  toolResults: { label: "Tool results", color: "#c15c8f" },
  other: { label: "Other, such as reasoning", color: "#a8a29a" },
};

const partLabel = (name: ContextPartName, { toolCount }: ContextResponse) =>
  name === "tools" ? `${PARTS.tools.label} (${toolCount})` : PARTS[name].label;

/** What fills the context of the model. */
export const ContextDialog = observer(({ onClose }: { onClose: () => void }) => {
  const { selectedModel, lastInputTokens, lastPeakInputTokens, isLoading, pendingApproval, ...chat } =
    useApplicationStatusStore();
  const { compact } = useChatService();
  const [response, setResponse] = useState<ContextResponse>();
  const [error, setError] = useState<string>();

  // Read again after every step of a run in progress.
  useEffect(() => {
    let mounted = true;
    chat.getContext().then(
      (result) => {
        if (!mounted) return;
        setResponse(result);
        setError(undefined);
      },
      (reason: unknown) => mounted && setError(reason instanceof Error ? reason.message : String(reason)),
    );
    return () => {
      mounted = false;
    };
  }, [lastInputTokens, isLoading]);

  const maxTokens = chat.getMaxInputTokens();
  const usage = response && contextUsage(response, lastInputTokens);

  return (
    <Dialog title="Context" onClose={onClose}>
      {error && <div className={styles.error}>{error}</div>}
      {!response && !error && <div className={styles.empty}>Loading...</div>}
      {response && usage && (
        <>
          <div className={styles.header}>
            <div>
              <div className={styles.summary}>
                {formatTokens(usage.total)} / {formatTokens(maxTokens)} tokens ({formatShare(usage.total, maxTokens)})
              </div>
              <div className={styles.summaryModel}>{selectedModel}</div>
            </div>
            <Button
              primary
              label="Compact now"
              disabled={isLoading || pendingApproval !== undefined || lastInputTokens === 0}
              onClick={() => {
                compact();
                onClose();
              }}
            />
          </div>
          <div className={styles.bar}>
            {usage.parts.map(({ name, tokens }) => (
              <div
                key={name}
                className={styles.segment}
                style={{ width: `${(tokens / maxTokens) * 100}%`, background: PARTS[name].color }}
                title={`${partLabel(name, response)}: ${formatTokens(tokens)}`}
              />
            ))}
          </div>
          {usage.parts.map(({ name, tokens }) => (
            <DialogRow
              key={name}
              name={
                <>
                  <span className={styles.swatch} style={{ background: PARTS[name].color }} />
                  {partLabel(name, response)}
                </>
              }
              value={`${formatTokens(tokens)} (${formatShare(tokens, maxTokens)})`}
            />
          ))}
          <DialogRow
            name={
              <>
                <span className={styles.swatch} />
                Free
              </>
            }
            value={formatTokens(Math.max(0, maxTokens - usage.total))}
          />
          <div className={styles.hint}>
            {usage.estimated
              ? "All of it goes to the model with the next message. The ring counts the instructions and the tools from the next answer on."
              : usage.total > maxTokens
                ? "This is more than the model takes, so it does not get all of it. The next message compacts the conversation."
                : "All of it goes to the model with every message. The parts are estimates."}
            {!chat.isMaxInputTokensKnown &&
              ` The limit of this model is not known, so ${formatTokens(maxTokens)} tokens are assumed; a local model may have less. The preferences have a field for it.`}
          </div>
          {response.largestResults.length > 0 && (
            <div className={styles.group}>
              <div className={styles.groupLabel}>Largest tool results</div>
              {response.largestResults.map(({ toolName, summary, tokens }, index) => (
                <DialogRow key={index} name={`${toolTitle(toolName)} ${summary}`.trim()} value={formatTokens(tokens)} />
              ))}
            </div>
          )}
          <div className={styles.group}>
            <div className={styles.groupLabel}>Conversation</div>
            <DialogRow name="Messages that the model remembers" value={`${response.turns} of ${response.maxTurns}`} />
            {lastPeakInputTokens > 0 && (
              <DialogRow
                name="Largest request of the last answer"
                value={`${formatTokens(lastPeakInputTokens)} tokens`}
              />
            )}
            <div className={styles.hint}>
              With a new message the model forgets the ones before the last {response.maxTurns}, with their answers and
              tool results. At {COMPACTION_THRESHOLD * 100}% of the context the conversation is replaced with a summary.
            </div>
          </div>
        </>
      )}
    </Dialog>
  );
});
