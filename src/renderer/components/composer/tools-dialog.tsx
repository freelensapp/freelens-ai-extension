import { useEffect, useState } from "react";
import { useApplicationStatusStore } from "../../context/application-context";
import { Dialog } from "../dialog";
import styles from "./dialogs.module.scss";

import type { ToolDescription } from "../../../common/bridge/protocol";

/** The tools that the agent has for this cluster. */
export const ToolsDialog = ({ onClose }: { onClose: () => void }) => {
  const { getAvailableTools } = useApplicationStatusStore();
  const [tools, setTools] = useState<ToolDescription[]>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let mounted = true;
    getAvailableTools().then(
      (result) => mounted && setTools(result),
      (reason: unknown) => mounted && setError(reason instanceof Error ? reason.message : String(reason)),
    );
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <Dialog title="Tools" onClose={onClose}>
      {error && <div className={styles.error}>{error}</div>}
      {!tools && !error && <div className={styles.empty}>Loading...</div>}
      {tools?.map(({ name, description }) => (
        <div key={name} className={styles.tool}>
          <div className={styles.toolName}>{name}</div>
          <div className={styles.toolDescription}>{description}</div>
        </div>
      ))}
    </Dialog>
  );
};
