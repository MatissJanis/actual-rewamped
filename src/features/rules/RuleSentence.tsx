import { Fragment } from 'react'
import { cx } from '../../ui'
import type { Part } from './meta'
import styles from './RuleSentence.module.css'

/** One clause of a rule as a chip: quiet words, then the value in bold. */
export function Chip({ part }: { part: Part }) {
  return (
    <span className={cx(styles.chip, part.danger && styles.danger)}>
      {part.split && <i>Part {part.split}</i>}
      <span>{part.lead}</span>
      {part.value !== undefined && <b data-money={part.money ? '' : undefined}>{part.value}</b>}
    </span>
  )
}

/** Chips in a wrapping line, with an optional joining word ("and" / "or") between them. */
export function Chips({ parts, joiner }: { parts: Part[]; joiner?: string }) {
  return (
    <span className={styles.chips}>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && joiner && <span className={styles.joiner}>{joiner}</span>}
          <Chip part={p} />
        </Fragment>
      ))}
    </span>
  )
}
