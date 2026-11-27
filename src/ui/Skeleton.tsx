import styles from './Skeleton.module.css'

/** A soft placeholder bar while data loads. Size it with width / height (CSS values). */
export function Skeleton({ width = '100%', height = 16 }: { width?: number | string; height?: number | string }) {
  return <span className={styles.skeleton} style={{ width, height }} aria-hidden="true" />
}
