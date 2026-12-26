import { Renderer } from "@freelensapp/extensions";
import { observer } from "mobx-react";
import { useState } from "react";
import {
  ASK_TIME_RANGES,
  type AskTarget,
  buildAskPrompt,
  DEFAULT_ASK_TIME_RANGE,
  describeTarget,
  presetsFor,
  sourcesFor,
} from "../../../common/chat/ask";
import { FreeLensAiIcon } from "../freelens-ai-icon";
import styles from "./ask-dialog.module.scss";
import { askDialog, pendingPrompt } from "./ask-state";

const {
  Component: { Button, Dialog },
} = Renderer;

interface AskDialogProps {
  /** Opens the chat page, which takes the prompt. */
  navigate: () => void;
}

interface ContentProps extends AskDialogProps {
  target: AskTarget;
}

/** The preview opens at the end of the body, which can be below what is visible. */
const scrollToPreview = (element: HTMLElement | null) => element?.scrollIntoView?.({ block: "nearest" });

function AskDialogContent({ target, navigate }: ContentProps) {
  const presets = presetsFor(target);
  const sources = sourcesFor(target);
  const [presetId, setPresetId] = useState<string | undefined>(presets[0]?.id);
  const [question, setQuestion] = useState(presets[0]?.question(target) ?? "");
  const [sourceIds, setSourceIds] = useState(() =>
    sources.filter((source) => source.isDefault(target)).map((source) => source.id),
  );
  const [timeRange, setTimeRange] = useState(DEFAULT_ASK_TIME_RANGE);
  const [previewOpen, setPreviewOpen] = useState(false);

  const prompt = buildAskPrompt(target, question, sourceIds, timeRange);
  const timed = sources.some((source) => source.timed && sourceIds.includes(source.id));

  const ask = () => {
    pendingPrompt.set(prompt);
    askDialog.close();
    navigate();
  };

  return (
    <div className={styles.dialog} role="dialog" aria-label="Ask AI">
      <div className={styles.header}>
        <FreeLensAiIcon />
        <div>
          <h2 className={styles.title}>Ask AI</h2>
          <div className={styles.subtitle}>About {describeTarget(target)}</div>
        </div>
      </div>

      <div className={styles.body}>
        <div role="group" aria-label="Suggested questions">
          <div className={styles.label}>Suggested questions</div>
          <div className={styles.chips}>
            {presets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={styles.chip}
                aria-pressed={presetId === preset.id}
                onClick={() => {
                  setPresetId(preset.id);
                  setQuestion(preset.question(target));
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <label>
          <span className={styles.label}>Question</span>
          <textarea
            className={styles.question}
            value={question}
            rows={4}
            onChange={(event) => {
              setQuestion(event.target.value);
              setPresetId(undefined);
            }}
          />
        </label>

        <div role="group" aria-label="Context to read">
          <div className={styles.label}>Context to read</div>
          <div className={styles.sources}>
            {sources.map((source) => (
              <label key={source.id} className={styles.source}>
                <input
                  type="checkbox"
                  checked={sourceIds.includes(source.id)}
                  onChange={(event) => {
                    const { checked } = event.target;
                    setSourceIds((ids) => (checked ? [...ids, source.id] : ids.filter((id) => id !== source.id)));
                  }}
                />
                <span>
                  {source.label}
                  <small className={styles.description}>{source.description(target)}</small>
                </span>
              </label>
            ))}
          </div>
          <p className={styles.hint}>
            The agent reads these first, with its own tools. It can read more if it needs to, as the permission mode of
            the chat allows.
          </p>
        </div>

        {timed ? (
          <div role="group" aria-label="Time range">
            <div className={styles.label}>Time range</div>
            <div className={styles.chips}>
              {ASK_TIME_RANGES.map((range) => (
                <button
                  key={range.id}
                  type="button"
                  className={styles.chip}
                  aria-pressed={timeRange.id === range.id}
                  onClick={() => setTimeRange(range)}
                >
                  {range.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {previewOpen ? (
          <div role="group" aria-label="Prompt preview" ref={scrollToPreview}>
            <div className={styles.label}>Prompt preview</div>
            <pre className={styles.preview}>{prompt}</pre>
          </div>
        ) : null}
      </div>

      <div className={styles.footer}>
        <Button
          plain
          label={previewOpen ? "Hide preview" : "Preview prompt"}
          onClick={() => setPreviewOpen((open) => !open)}
        />
        <span className={styles.spacer} />
        <Button plain label="Cancel" onClick={() => askDialog.close()} />
        <Button primary label="Ask AI" disabled={!question.trim()} onClick={ask} />
      </div>
    </div>
  );
}

/**
 * The dialog of the "Ask AI" menu items: choose the question and what
 * the agent reads for it, then open the chat with the prompt. Rendered once per
 * cluster frame, over whatever page the menu was opened on. The host's Dialog
 * closes it on Escape, on a click outside and on navigation.
 */
export const AskDialog = observer(function AskDialog({ navigate }: AskDialogProps) {
  const { target } = askDialog;
  return (
    <Dialog isOpen={target !== undefined} close={askDialog.close}>
      {target ? <AskDialogContent target={target} navigate={navigate} /> : null}
    </Dialog>
  );
});
