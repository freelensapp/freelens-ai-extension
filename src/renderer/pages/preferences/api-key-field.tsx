import { Common, Renderer } from "@freelensapp/extensions";
import * as MobxReact from "mobx-react";
import * as React from "react";
import { AIProviders, PROVIDERS } from "../../../common/provider/ai-models";
import { PreferencesStore } from "../../../common/store";
import useLog from "../../utils/logger/logger-service";
import styles from "./preferences-page.module.scss";

const { observer } = MobxReact;
const { useEffect, useMemo, useState } = React;

const {
  Component: { Button, Input },
} = Renderer;

export interface ApiKeyFieldProps {
  extension: Renderer.LensExtension;
  provider: AIProviders;
}

/**
 * The API key of a provider: typed and saved here, encrypted by the host, and never
 * shown again. The store has only whether a key is saved. Without a secret store
 * there is nothing to save it in, and the page says so rather than fall back to
 * clear text.
 */
export const ApiKeyField = observer(({ extension, provider }: ApiKeyFieldProps) => {
  const { log } = useLog("ApiKeyField");
  const preferencesStore = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  const { label, credential, environment } = PROVIDERS[provider];
  const saved = preferencesStore.savedKeys.includes(provider);
  const variable = preferencesStore.environmentKeys[provider];
  const credentials = useMemo(() => Common.Credentials.forExtension(extension), [extension]);

  // Undefined until the host has answered.
  const [available, setAvailable] = useState<boolean>();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    credentials
      .isAvailable()
      .catch((reason) => {
        log.error("Could not ask for the secret store: ", reason);
        return false;
      })
      .then((answer) => {
        if (!cancelled) {
          setAvailable(answer);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [credentials]);

  const change = async (action: string, apply: () => Promise<void>, nowSaved: boolean) => {
    setError(undefined);
    try {
      await apply();
      preferencesStore.savedKeys = [
        ...preferencesStore.savedKeys.filter((other) => other !== provider),
        ...(nowSaved ? [provider] : []),
      ];
      if (provider === AIProviders.OPEN_AI) {
        // A key of an earlier version that main could not move is outdated now.
        preferencesStore.openAIKey = "";
      }
      setDraft("");
    } catch (reason) {
      log.error(`Could not ${action} the API key: `, reason);
      setError(`Could not ${action} the API key: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  };

  const save = () => {
    const key = draft.trim();
    if (key) {
      void change("save", () => credentials.set(credential, key), true);
    }
  };

  const remove = () => void change("remove", () => credentials.delete(credential), false);

  return (
    <div role="group" aria-label={`${label} API key`}>
      <div className={styles.label}>API key</div>
      {variable && (
        <div className={styles.hint}>
          The {variable} environment variable of Freelens is set, and is used instead of a key saved here.
        </div>
      )}
      {available === false ? (
        <div className={styles.hint}>
          This system has no secret store to encrypt the key with, so it cannot be saved here, and a key that an earlier
          version saved in clear text was removed. Set the {environment[0]} environment variable of Freelens instead.
          {Common.App.isLinux &&
            " Or run GNOME Keyring, KeePassXC or KWallet, and start Freelens with --password-store=gnome-libsecret or " +
              "--password-store=kwallet6 if it does not find it."}
        </div>
      ) : (
        <>
          <div className={styles.hint}>
            {saved
              ? "An API key is saved, encrypted. Save another one to replace it."
              : "No API key is saved. It is kept encrypted, with the secret store of the system."}
          </div>
          <div className={styles.apiKeyRow}>
            <div className={styles.apiKeyInput}>
              <Input
                type="password"
                placeholder={`Put here your ${label} API key`}
                value={draft}
                onChange={(value: string) => setDraft(value)}
                onSubmit={save}
              />
            </div>
            <Button primary label="Save API key" disabled={!draft.trim()} onClick={save} />
            {saved && <Button plain label="Remove API key" onClick={remove} />}
          </div>
        </>
      )}
      {error && <div className={styles.error}>{error}</div>}
    </div>
  );
});
