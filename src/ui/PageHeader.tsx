import type { ReactNode } from 'react'
import { Icon } from './Icon'
import { Link } from './Link'
import styles from './PageHeader.module.css'
import { cx } from './cx'

type Props = {
  /** Small accent line above the title ("Checking account", "Last 12 months"). */
  kicker?: ReactNode
  /** Replaces the kicker with a row of controls (the budget's month switcher). */
  toolbar?: ReactNode
  title: ReactNode
  /** The 96px title, for the screen whose title is the content (the budget month). */
  mega?: boolean
  /** View-transition name for the title alone, when it should slide on its own (`'month'`). */
  titleTransition?: string
  /** Under the title: a sentence, `Stats`, or actions. */
  children?: ReactNode
  /** Right-hand slot for the screen's one rich colour moment (a `Card`). It morphs between screens. */
  hero?: ReactNode
}

/** The editorial header that sits directly on the canvas at the top of every screen. */
export function PageHeader({ kicker, toolbar, title, mega, titleTransition, children, hero }: Props) {
  return (
    <header className={styles.head}>
      <div className={styles.left}>
        {toolbar ? <div className={styles.toolbar}>{toolbar}</div> : kicker ? <p className={styles.kicker}>{kicker}</p> : null}
        <h1 className={cx(styles.title, mega && styles.mega)} style={titleTransition ? { viewTransitionName: titleTransition } : undefined}>
          {title}
        </h1>
        {children && <div className={styles.sub}>{children}</div>}
      </div>
      {hero && <div className={styles.hero}>{hero}</div>}
    </header>
  )
}

/** The way back from a detail screen to its list, in the kicker's place: `‹ Rules`. Use it as the `kicker`, or first in a `toolbar`. */
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link to={to} className={styles.back}><Icon name="left" size={16} />{children}</Link>
}

/** Accent text in the kicker style, for use inside a `toolbar`. */
export function Kicker({ children }: { children: ReactNode }) {
  return <span className={styles.kicker}>{children}</span>
}
