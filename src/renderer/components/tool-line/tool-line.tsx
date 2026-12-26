import { Renderer } from "@freelensapp/extensions";
import { useState } from "react";
import { CodeBlock } from "../code-block";
import styles from "./tool-line.module.scss";

import type { ToolCall } from "../../../common/objects/message-object";

const {
  Component: { Icon },
} = Renderer;

const TOOLS: Record<string, { title: string; material: string }> = {
  freelens_resources: { title: "Read resources", material: "search" },
  freelens_pod_logs: { title: "Read pod logs", material: "subject" },
  freelens_warning_events: { title: "Read warning events", material: "warning" },
  freelens_cluster_version: { title: "Cluster version", material: "info" },
  freelens_app_info: { title: "Freelens details", material: "widgets" },
  freelens_secret_values: { title: "Read Secret values", material: "key" },
  freelens_create_resource: { title: "Create resource", material: "add_box" },
  freelens_update_resource: { title: "Update resource", material: "edit" },
  freelens_patch_resource: { title: "Patch resource", material: "tune" },
  freelens_delete_resource: { title: "Delete resource", material: "delete" },
  freelens_delete_pod: { title: "Delete pod", material: "delete" },
  freelens_rollout_restart: { title: "Rollout restart", material: "restart_alt" },
  freelens_kubectl: { title: "Run kubectl", material: "terminal" },
  freelens_helm: { title: "Run helm", material: "anchor" },
};

/** How the chat names a tool; one of an MCP server keeps its own name. */
export const toolTitle = (toolName: string): string => TOOLS[toolName]?.title ?? toolName;

const PLAIN_TEXT_RESULTS = ["freelens_pod_logs", "freelens_kubectl", "freelens_helm"];

// A denied and a stopped call were the user's decision, so they do not look failed.
const OUTCOMES = {
  success: { material: "check", label: "Done", className: styles.done },
  error: { material: "error_outline", label: "Failed", className: styles.failed },
  denied: { material: "block", label: "Denied", className: styles.ended },
  stopped: { material: "stop_circle", label: "Stopped", className: styles.ended },
};

export interface ToolLineProps {
  call: ToolCall;
  // A call without an outcome runs, or waits on an approval, only while this is set.
  active: boolean;
}

/** A tool call of the agent as one line of the transcript, which unfolds to its input and result. */
export const ToolLine = ({ call, active }: ToolLineProps) => {
  const [expanded, setExpanded] = useState(false);
  const { toolName, summary, input, result } = call;
  // The name of any other tool is the one its MCP server gave it.
  const { title, material } = TOOLS[toolName] ?? { title: toolName, material: "power" };
  const outcome = call.outcome ?? (active ? undefined : "stopped");
  const ending = outcome && OUTCOMES[outcome];

  return (
    <div className={styles.toolLine}>
      <button
        type="button"
        className={outcome === "error" ? `${styles.header} ${styles.failed}` : styles.header}
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
      >
        <Icon material={material} small className={styles.toolIcon} />
        <span className={styles.title}>{title}</span>
        {summary && (
          <span className={styles.summary} title={summary}>
            {summary}
          </span>
        )}
        <span className={styles.status} role="img" aria-label={ending?.label ?? "Running"} title={ending?.label}>
          {ending ? (
            <Icon material={ending.material} small className={ending.className} />
          ) : (
            <span className={styles.runningDot} />
          )}
        </span>
      </button>
      {expanded && (
        <div className={styles.body}>
          <div className={styles.toolName}>{toolName}</div>
          <div className={styles.sectionLabel}>Input</div>
          <CodeBlock language="yaml">{input}</CodeBlock>
          {result !== undefined && outcome !== "denied" && (
            <>
              <div className={styles.sectionLabel}>Result</div>
              <CodeBlock language={outcome === "error" || PLAIN_TEXT_RESULTS.includes(toolName) ? "text" : "yaml"}>
                {result || "(no output)"}
              </CodeBlock>
            </>
          )}
        </div>
      )}
    </div>
  );
};
