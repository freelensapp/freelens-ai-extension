import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { PROVIDERS } from "../../../common/provider/ai-models";
import { offeredModels } from "../../../common/provider/chat-readiness";
import { isSameModel, modelKey } from "../../../common/provider/model-list";
import { PreferencesStore } from "../../../common/store";
import { useApplicationStatusStore } from "../../context/application-context";
import { Dialog } from "../dialog";
import styles from "./dialogs.module.scss";

const {
  Component: { Icon },
} = Renderer;

/** Picks one of the models of the preferences whose provider is turned on. */
export const ModelDialog = observer(({ onClose }: { onClose: () => void }) => {
  const { navigateToPreferences } = useApplicationStatusStore();
  const preferences = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  const { selection } = preferences;
  const models = offeredModels(preferences);

  return (
    <Dialog title="Switch model" onClose={onClose}>
      <div role="listbox" aria-label="Models">
        {models.map((model) => {
          const selected = selection !== undefined && isSameModel(model, selection);
          return (
            <button
              key={modelKey(model)}
              type="button"
              role="option"
              aria-selected={selected}
              className={styles.model}
              onClick={() => {
                preferences.selectModel(model);
                onClose();
              }}
            >
              <Icon material="check" small className={selected ? styles.check : styles.noCheck} />
              <span className={styles.modelName}>{model.name}</span>
              <span className={styles.modelProvider}>{PROVIDERS[model.provider]?.label ?? model.provider}</span>
            </button>
          );
        })}
      </div>
      {models.length === 0 && <div className={styles.hint}>There is no model yet.</div>}
      <button type="button" className={styles.link} onClick={navigateToPreferences}>
        Add or remove models in the preferences...
      </button>
    </Dialog>
  );
});
