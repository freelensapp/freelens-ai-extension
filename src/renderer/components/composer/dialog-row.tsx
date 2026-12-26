import styles from "./dialogs.module.scss";

import type { ReactNode } from "react";

export const formatTokens = (value: number) => value.toLocaleString("en-US");

export const formatShare = (value: number, max: number) => {
  const share = Math.round((value / max) * 100);
  return share === 0 && value > 0 ? "<1%" : `${share}%`;
};

export const DialogRow = ({ name, value }: { name: ReactNode; value: string }) => (
  <div className={styles.row}>
    <span className={styles.name}>{name}</span>
    <span className={styles.value}>{value}</span>
  </div>
);
