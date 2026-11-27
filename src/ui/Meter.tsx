import type { CSSProperties } from 'react'
import styles from './Meter.module.css'
import { cx } from './cx'

type Props = {
  /** Filled fraction, 0 to 1. */
  value: number
  /** Turns red and shows a notch at `marker` (0 to 1): where the allowance ended. */
  over?: boolean
  marker?: number
  /** Fill colour; defaults to the inherited group colour `--g`, then the accent. */
  color?: string
  /** Give a label to expose it as a meter. Without one it is decorative, for use next to the numbers it draws. */
  label?: string
  className?: string
}

/** The slim colour meter. */
export function Meter({ value, over, marker = 1, color, label, className }: Props) {
  const v = Math.max(0, Math.min(1, value || 0))
  const a11y = label ? { role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(v * 100) } : { 'aria-hidden': true }
  return (
    <div {...a11y} className={cx(styles.meter, over && styles.over, className)} style={{ '--x': `${-(1 - v) * 100}%`, '--m': `${marker * 100}%`, ...(color && { '--fill': color }) } as CSSProperties}>
      <i />
      {over && <b />}
    </div>
  )
}
