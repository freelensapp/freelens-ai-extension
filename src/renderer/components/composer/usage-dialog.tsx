import { observer } from "mobx-react";
import { formatCost } from "../../../common/provider/model-pricing";
import { COMPACTION_THRESHOLD } from "../../../common/service/session-compaction";
import { PreferencesStore } from "../../../common/store";
import { useApplicationStatusStore } from "../../context/application-context";
import { Dialog } from "../dialog";
import styles from "./dialogs.module.scss";

const format = (value: number) => value.toLocaleString("en-US");
const percentage = (value: number, max: number) => Math.round((value / max) * 100);

const Row = ({ name, value }: { name: string; value: string }) => (
  <div className={styles.row}>
    <span>{name}</span>
    <span className={styles.value}>{value}</span>
  </div>
);

/** How full the context of the model is, and what the chat has cost since it was cleared. */
export const UsageDialog = observer(({ onClose }: { onClose: () => void }) => {
  const { selectedModel, lastInputTokens, lastPeakInputTokens, getMaxInputTokens, tokenUsage, sessionCost } =
    useApplicationStatusStore();
  const { sessionCostLimit } = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  const maxTokens = getMaxInputTokens();
  const cost = sessionCost === undefined ? "Unknown for this model" : formatCost(sessionCost);

  return (
    <Dialog title="Usage" onClose={onClose}>
      <div className={styles.group}>
        <div className={styles.groupLabel}>Context</div>
        <Row name="Model" value={selectedModel || "none"} />
        <Row
          name="Conversation"
          value={`${format(lastInputTokens)} / ${format(maxTokens)} tokens (${percentage(lastInputTokens, maxTokens)}%)`}
        />
        {lastPeakInputTokens > 0 && (
          <Row name="Largest request of the last answer" value={`${format(lastPeakInputTokens)} tokens`} />
        )}
        <div className={styles.hint}>
          The conversation is sent to the model with every message. At {COMPACTION_THRESHOLD * 100}% it is replaced with
          a summary; Compact does that at once.
        </div>
      </div>
      <div className={styles.group}>
        <div className={styles.groupLabel}>Cost of this chat</div>
        <Row name="Input tokens" value={format(tokenUsage.input)} />
        <Row name="Of these from the cache" value={format(tokenUsage.cached)} />
        <Row name="Output tokens" value={format(tokenUsage.output)} />
        <Row
          name="Estimated cost"
          value={
            sessionCost !== undefined && sessionCostLimit > 0
              ? `${cost} / ${formatCost(sessionCostLimit)} (${percentage(sessionCost, sessionCostLimit)}%)`
              : cost
          }
        />
        <div className={styles.hint}>
          An estimate from the list price of the model. The limit is set in the preferences, and stops nothing. Clearing
          the chat starts from zero.
        </div>
      </div>
    </Dialog>
  );
});
