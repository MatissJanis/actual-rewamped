import { Fragment } from 'react'
import styles from './Keys.module.css'
import { keycaps } from './registry'

/** Keycaps for a shortcut: `'mod+k'`, `'g b'` (a sequence, shown as "G then B"). */
export function Keys({ of }: { of: string }) {
  return (
    <span className={styles.keys}>
      {keycaps(of).map((caps, i) => (
        <Fragment key={i}>
          {i > 0 && <span className={styles.then}>then</span>}
          {caps.map((cap) => <kbd key={cap} className={styles.key}>{cap}</kbd>)}
        </Fragment>
      ))}
    </span>
  )
}
