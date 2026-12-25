import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { PreferencesStore } from "../../../common/store";
import { useApplicationStatusStore } from "../../context/application-context";
import { Dialog } from "../dialog";
import styles from "./dialogs.module.scss";

const {
  Component: { Icon },
} = Renderer;

/** Picks one of the models of the preferences. */
export const ModelDialog = observer(({ onClose }: { onClose: () => void }) => {
  const { selectedModel, setSelectedModel, navigateToPreferences } = useApplicationStatusStore();
  const { models } = PreferencesStore.getInstanceOrCreate<PreferencesStore>();

  return (
    <Dialog title="Switch model" onClose={onClose}>
      <div role="listbox" aria-label="Models">
        {models.map(({ provider, name }) => (
          <button
            key={`${provider}/${name}`}
            type="button"
            role="option"
            aria-selected={name === selectedModel}
            className={styles.model}
            onClick={() => {
              setSelectedModel(name);
              onClose();
            }}
          >
            <Icon material="check" small className={name === selectedModel ? styles.check : styles.noCheck} />
            <span className={styles.modelName}>{name}</span>
          </button>
        ))}
      </div>
      <button type="button" className={styles.link} onClick={navigateToPreferences}>
        Add or remove models in the preferences...
      </button>
    </Dialog>
  );
});
