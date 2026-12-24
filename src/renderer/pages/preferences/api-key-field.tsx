import { Common, Renderer } from "@freelensapp/extensions";
import * as MobxReact from "mobx-react";
import * as React from "react";
import { OPENAI_KEY_CREDENTIAL } from "../../../common/provider/openai-key";
import { PreferencesStore } from "../../../common/store";
import useLog from "../../utils/logger/logger-service";
import styles from "./preferences-page.module.scss";

const { observer } = MobxReact;
const { useEffect, useMemo, useState } = React;

const {
  Component: { Button, Input },
} = Renderer;

/**
 * The API key: typed and saved here, encrypted by the host, and never shown
 * again. The store has only whether a key is saved. Without a secret store
 * there is nothing to save it in, and the page says so rather than fall back to
 * clear text.
 */
export const ApiKeyField = observer(({ extension }: { extension: Renderer.LensExtension }) => {
  const { log } = useLog("ApiKeyField");
  const preferencesStore = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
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

  const change = async (action: string, apply: () => Promise<void>, saved: boolean) => {
    setError(undefined);
    try {
      await apply();
      preferencesStore.openAIKeySaved = saved;
      // A key of an earlier version that main could not move is outdated now.
      preferencesStore.openAIKey = "";
      setDraft("");
    } catch (reason) {
      log.error(`Could not ${action} the API key: `, reason);
      setError(`Could not ${action} the API key: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  };

  const save = () => {
    const key = draft.trim();
    if (key) {
      void change("save", () => credentials.set(OPENAI_KEY_CREDENTIAL, key), true);
    }
  };

  const remove = () => void change("remove", () => credentials.delete(OPENAI_KEY_CREDENTIAL), false);

  return (
    <>
      <div className={styles.label}>API key</div>
      {preferencesStore.openAIKeyFromEnvironment && (
        <div className={styles.hint}>
          The OPENAI_API_KEY environment variable of Freelens is set, and is used instead of a key saved here.
        </div>
      )}
      {available === false ? (
        <div className={styles.hint}>
          This system has no secret store to encrypt the key with, so it cannot be saved here, and a key that an earlier
          version saved in clear text was removed. Set the OPENAI_API_KEY environment variable of Freelens instead.
          {Common.App.isLinux &&
            " Or run GNOME Keyring, KeePassXC or KWallet, and start Freelens with --password-store=gnome-libsecret or " +
              "--password-store=kwallet6 if it does not find it."}
        </div>
      ) : (
        <>
          <div className={styles.hint}>
            {preferencesStore.openAIKeySaved
              ? "An API key is saved, encrypted. Save another one to replace it."
              : "No API key is saved. It is kept encrypted, with the secret store of the system."}
          </div>
          <div className={styles.apiKeyRow}>
            <div className={styles.apiKeyInput}>
              <Input
                type="password"
                placeholder="Put here your OpenAI API key"
                value={draft}
                onChange={(value: string) => setDraft(value)}
                onSubmit={save}
              />
            </div>
            <Button primary label="Save API key" disabled={!draft.trim()} onClick={save} />
            {preferencesStore.openAIKeySaved && <Button plain label="Remove API key" onClick={remove} />}
          </div>
        </>
      )}
      {error && <div className={styles.error}>{error}</div>}
    </>
  );
});
