import { observer } from "mobx-react";
import { PERMISSION_MODES, type PermissionMode } from "../../../common/agent/permission-mode";
import { PreferencesStore } from "../../../common/store";
import { useApplicationStatusStore } from "../../context/application-context";
import styles from "./permission-mode-select.module.scss";

const NOT_REMEMBERED = "This mode is not remembered after a restart of Freelens.";

const MODES: Record<PermissionMode, { label: string; description: string }> = {
  manual: {
    label: "Manual",
    description:
      "The agent asks before every change and every tool of an MCP server. It asks before reading pod logs and the " +
      "values of Secrets too, unless that is turned off in the preferences.",
  },
  acceptEdits: {
    label: "Accept edits",
    description:
      "The agent reads without asking, and creates, updates and patches resources. It asks before everything else: " +
      "a deletion, a restart, a kubectl or helm command that changes something, a tool of an MCP server, the values " +
      "of a Secret.",
  },
  auto: {
    label: "Auto",
    description:
      "The agent reads and changes the cluster without asking, and uses the tools of MCP servers. It still asks " +
      `before a deletion, a kubectl or helm command not known to be safe, and the values of a Secret. ${NOT_REMEMBERED}`,
  },
  yolo: {
    label: "YOLO",
    description:
      "The agent never asks, not even before it deletes something or reads the values of a Secret. " + NOT_REMEMBERED,
  },
};

const MODE_CLASSES: Partial<Record<PermissionMode, string>> = { auto: styles.warning, yolo: styles.danger };

const tooltip = (mode: PermissionMode) => `${MODES[mode].label}: ${MODES[mode].description}`;

/** What the agent asks about before it runs, for the chat of this cluster. A change applies to a run in progress. */
export const PermissionModeSelect = observer(() => {
  const { permissionMode, setPermissionMode } = useApplicationStatusStore();
  const { yoloModeEnabled } = PreferencesStore.getInstanceOrCreate<PreferencesStore>();
  const modes = PERMISSION_MODES.filter((mode) => mode !== "yolo" || yoloModeEnabled);

  return (
    <select
      className={`${styles.modeSelect} ${MODE_CLASSES[permissionMode] ?? ""}`}
      value={permissionMode}
      onChange={(event) => setPermissionMode(event.target.value as PermissionMode)}
      title={tooltip(permissionMode)}
      aria-label="Permission mode"
    >
      {modes.map((mode) => (
        <option key={mode} value={mode} title={tooltip(mode)}>
          {MODES[mode].label}
        </option>
      ))}
    </select>
  );
});
