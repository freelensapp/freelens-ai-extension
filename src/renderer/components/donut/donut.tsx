import styles from "./donut.module.scss";

interface DonutProps {
  /** Percentages, 0-100, from the outermost ring inwards; `null` leaves the place of a ring empty. */
  rings: (number | null)[];
  label: string;
  ariaLabel: string;
  title?: string;
  onClick: () => void;
}

const SIZE = 22;
const STROKE = 3;
/** From the middle of one ring to the middle of the next one. */
const RING_STEP = 4.5;

/** Amber past 70%, red past 90%; primary color otherwise. */
function fillClass(pct: number): string {
  if (pct >= 90) return styles.high;
  if (pct >= 70) return styles.medium;
  return styles.low;
}

function Ring({ percentage, radius }: { percentage: number; radius: number }) {
  const pct = Math.max(0, Math.min(100, percentage));
  const circumference = 2 * Math.PI * radius;
  const filled = (pct / 100) * circumference;
  const circle = { cx: SIZE / 2, cy: SIZE / 2, r: radius, fill: "none", strokeWidth: STROKE };
  return (
    <>
      <circle className={styles.track} {...circle} />
      {/* A round cap would draw a dot for an empty arc. */}
      {filled > 0 ? (
        <circle
          className={fillClass(pct)}
          {...circle}
          strokeLinecap="round"
          strokeDasharray={`${filled} ${circumference - filled}`}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        />
      ) : null}
    </>
  );
}

/** A small button of the composer status strip: rings filled by percentage, and a label. */
export function Donut({ rings, label, ariaLabel, title, onClick }: DonutProps) {
  return (
    <button type="button" className={styles.donut} onClick={onClick} aria-label={ariaLabel} title={title}>
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
        {rings.map((percentage, index) =>
          percentage === null ? null : (
            <Ring key={index} percentage={percentage} radius={(SIZE - STROKE) / 2 - index * RING_STEP} />
          ),
        )}
      </svg>
      <span className={styles.label}>{label}</span>
    </button>
  );
}
