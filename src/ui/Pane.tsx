import type { HTMLAttributes } from 'react'
import styles from './Pane.module.css'
import { cx } from './cx'

type Props = HTMLAttributes<HTMLElement> & {
  /** The screen's primary pane: it morphs into the next screen's primary pane. One per screen. */
  main?: boolean
  /** Standard inner padding for prose and lists. Leave off for tables that manage their own. */
  padded?: boolean
}

/** An opaque floating surface. Screens are a PageHeader on the canvas plus one or more panes. */
export function Pane({ main, padded, className, ...rest }: Props) {
  return <section {...rest} className={cx(styles.pane, main && styles.main, padded && styles.padded, className)} />
}
