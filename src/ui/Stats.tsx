import type { ReactNode } from 'react'
import styles from './Stats.module.css'
import { cx } from './cx'

type Stat = { label: string; value: ReactNode; /** The big accent one. */ main?: boolean; negative?: boolean }

/** A row of labelled figures for under a PageHeader title (Balance, Cleared, Uncleared). */
export function Stats({ items }: { items: Stat[] }) {
  return (
    <dl className={styles.stats}>
      {items.map((s) => (
        <div key={s.label} className={cx(s.main && styles.main)}>
          <dt>{s.label}</dt>
          <dd className={cx(s.negative && styles.negative)}>{s.value}</dd>
        </div>
      ))}
    </dl>
  )
}
