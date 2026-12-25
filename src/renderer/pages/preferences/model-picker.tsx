import { Renderer } from "@freelensapp/extensions";
import * as MobxReact from "mobx-react";
import * as React from "react";
import { type AIProviders, PROVIDERS } from "../../../common/provider/ai-models";
import { hasModel, normalizeModelName } from "../../../common/provider/model-list";
import { PreferencesStore } from "../../../common/store";
import { ModelDiscoveryIpc } from "../../business/provider/model-discovery-ipc";
import styles from "./preferences-page.module.scss";

import type { DiscoverModelsAnswer } from "../../../common/provider/model-discovery";

const { observer } = MobxReact;
const { useRef, useState } = React;

const {
  Component: { Select },
} = Renderer;

export interface ModelPickerProps {
  provider: AIProviders;
  onPick: (name: string) => void;
}

/**
 * Picks a model of the provider to add: one of those that the provider lists for the
 * key, or any other name typed into the same field. The list is asked for each time
 * the menu opens, so it follows the key and the base URL. Give it the provider as
 * its `key`, as its state is of one provider.
 */
export const ModelPicker = observer(({ provider, onPick }: ModelPickerProps) => {
  const { models } = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  const [answer, setAnswer] = useState<DiscoverModelsAnswer>();
  const [loading, setLoading] = useState(false);
  const [typed, setTyped] = useState("");
  // The answers can come in another order than the menu was opened in.
  const lastRequest = useRef(0);
  const { label, exampleModel } = PROVIDERS[provider];

  const discover = async () => {
    const request = ++lastRequest.current;
    setLoading(true);
    const next = await ModelDiscoveryIpc.getInstance().discoverModels(provider);
    if (request === lastRequest.current) {
      setAnswer(next);
      setLoading(false);
    }
  };

  const listed = answer && "models" in answer ? answer.models : [];
  const error = answer && "error" in answer ? answer.error : undefined;
  const typedName = normalizeModelName(typed);
  const options = listed
    .filter((name) => !hasModel(models, provider, name))
    .map((name) => ({ value: name, label: name }));
  if (typedName && !listed.includes(typedName) && !hasModel(models, provider, typedName)) {
    options.push({ value: typedName, label: `Add "${typedName}"` });
  }

  const emptyMessage = () => {
    if (typedName) {
      return "This model is in the list already.";
    }
    return error
      ? `Could not list the models of ${label}: ${error} Type a name to add it.`
      : "No other model. Type a name to add it.";
  };

  return (
    <Select
      aria-label="Model to add"
      placeholder={`Choose a model, or type a name, e.g. ${exampleModel}`}
      options={options}
      isLoading={loading}
      onMenuOpen={() => void discover()}
      onInputChange={(value: string) => setTyped(value)}
      onChange={(option: Renderer.Component.SelectOption<string> | null) => {
        if (option) {
          onPick(option.value);
        }
      }}
      loadingMessage={() => `Asking ${label} for its models...`}
      noOptionsMessage={() => <div className={styles.pickerMessage}>{emptyMessage()}</div>}
      themeName="lens"
    />
  );
});
