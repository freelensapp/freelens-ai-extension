import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import {
  isThinkingDisabled,
  REASONING_EFFORTS,
  type ReasoningEffort,
  toReasoningEffort,
} from "../../../common/provider/reasoning-effort";
import { PreferencesStore } from "../../../common/store";
import { useApplicationStatusStore } from "../../context/application-context";
import { Dialog } from "../dialog";
import styles from "./dialogs.module.scss";

const {
  Component: { Icon },
} = Renderer;

export const EFFORT_TITLES: Record<ReasoningEffort, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  max: "Max",
};

const EFFORT_DESCRIPTIONS: Record<ReasoningEffort, string> = {
  low: "Minimal thinking, fastest responses",
  medium: "Moderate thinking",
  high: "Deep reasoning",
  xhigh: "Deeper than high",
  max: "Maximum effort",
};

const OPTIONS = [
  { effort: undefined, title: "Default", description: "What the model does on its own" },
  ...REASONING_EFFORTS.map((effort) => ({
    effort,
    title: EFFORT_TITLES[effort],
    description: EFFORT_DESCRIPTIONS[effort],
  })),
];

/** Sets how much the models think, those of every provider and cluster. */
export const EffortDialog = observer(({ onClose }: { onClose: () => void }) => {
  const { navigateToPreferences } = useApplicationStatusStore();
  const preferences = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  const { selection } = preferences;
  const current = toReasoningEffort(preferences.openAIReasoningEffort);

  if (selection && isThinkingDisabled(preferences, selection)) {
    return (
      <Dialog title="Effort" onClose={onClose}>
        <div className={styles.hint}>This model is asked not to think, so it gets no effort.</div>
        <button type="button" className={styles.link} onClick={navigateToPreferences}>
          Change "Disable thinking mode" in the preferences...
        </button>
      </Dialog>
    );
  }

  return (
    <Dialog title="Effort" onClose={onClose}>
      <div role="listbox" aria-label="Effort levels">
        {OPTIONS.map(({ effort, title, description }) => (
          <button
            key={title}
            type="button"
            role="option"
            aria-selected={effort === current}
            className={styles.option}
            onClick={() => {
              preferences.openAIReasoningEffort = effort ?? "";
              onClose();
            }}
          >
            <Icon material="check" small className={effort === current ? styles.check : styles.noCheck} />
            <span className={styles.optionText}>
              {title}
              <span className={styles.optionDescription}>{description}</span>
            </span>
          </button>
        ))}
      </div>
      <div className={styles.hint}>
        A model without the chosen level gets the nearest one that it has. An endpoint of your own gets the level as it
        is, and may refuse it.
      </div>
    </Dialog>
  );
});
