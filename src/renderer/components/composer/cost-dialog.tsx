import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { formatCost, isOverCostLimit } from "../../../common/provider/model-pricing";
import { PreferencesStore } from "../../../common/store";
import { useApplicationStatusStore } from "../../context/application-context";
import { Dialog } from "../dialog";
import { DialogRow, formatShare, formatTokens } from "./dialog-row";
import styles from "./dialogs.module.scss";

const {
  Component: { Button },
} = Renderer;

/** What the chat has used and cost since it was cleared. */
export const CostDialog = observer(({ onClose }: { onClose: () => void }) => {
  const { selectedModel, tokenUsage, sessionCost, navigateToPreferences } = useApplicationStatusStore();
  const { sessionCostLimit } = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  const { input, cached, cacheWrite, output } = tokenUsage;
  const cost = sessionCost === undefined ? "Unknown for this model" : formatCost(sessionCost);

  return (
    <Dialog title="Cost of this chat" onClose={onClose}>
      {sessionCost !== undefined && isOverCostLimit(sessionCost, sessionCostLimit) && (
        <div className={styles.header}>
          <div className={styles.error}>Over the limit of {formatCost(sessionCostLimit)}</div>
          <Button primary label="Change the limit" onClick={navigateToPreferences} />
        </div>
      )}
      <DialogRow
        name="Estimated cost"
        value={
          sessionCost !== undefined && sessionCostLimit > 0
            ? `${cost} / ${formatCost(sessionCostLimit)} (${formatShare(sessionCost, sessionCostLimit)})`
            : cost
        }
      />
      <DialogRow name="Input tokens" value={formatTokens(input)} />
      <DialogRow name="Of these read from the cache" value={formatTokens(cached)} />
      {cacheWrite !== undefined && <DialogRow name="Of these written to the cache" value={formatTokens(cacheWrite)} />}
      <DialogRow name="Output tokens" value={formatTokens(output)} />
      <div className={styles.hint}>
        An estimate for all of the tokens at the list price of {selectedModel || "the selected model"}. The limit is set
        in the preferences, and stops nothing. Clearing the chat starts from zero.
      </div>
    </Dialog>
  );
});
