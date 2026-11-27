import { useRef } from 'react'
import type { CSSProperties, PointerEvent, ReactNode } from 'react'
import styles from './Card.module.css'
import { cx } from './cx'
import { cardVars, reducedMotion } from './motion'

type Props = {
  /** Gradient palette 1-8 (an account's `color`). Or set --c1/--c2/--c3 yourself through `style` / `className`. */
  palette?: number
  /** Hero size: credit card proportions at the --card-w token. Off, it fills its container. */
  hero?: boolean
  /** Lean toward the pointer with a moving highlight. On by default. */
  tilt?: boolean
  /** Extra layers under the content (the To Budget liquid). They can read --rx / --ry. */
  backdrop?: ReactNode
  /** Layer above the content (a full-card state such as "All assigned"). */
  overlay?: ReactNode
  children?: ReactNode
  className?: string
  style?: CSSProperties
  'aria-hidden'?: boolean
}

/** The rich colour moment: a living gradient card. Content is laid out as a column, top to bottom, spread apart. */
export function Card({ palette, hero, tilt = true, backdrop, overlay, children, className, style, ...rest }: Props) {
  const card = useRef<HTMLDivElement>(null)

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const el = card.current
    if (!el || !tilt || reducedMotion()) return
    const r = e.currentTarget.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width
    const py = (e.clientY - r.top) / r.height
    el.dataset.live = ''
    el.style.setProperty('--ry', `${(px - 0.5) * 12}deg`)
    el.style.setProperty('--rx', `${(0.5 - py) * 10}deg`)
    el.style.setProperty('--mx', `${px * 100}%`)
    el.style.setProperty('--my', `${py * 100}%`)
  }
  function onPointerLeave() {
    const el = card.current
    if (!el) return
    delete el.dataset.live
    el.style.setProperty('--rx', '0deg')
    el.style.setProperty('--ry', '0deg')
  }

  return (
    <div {...rest} className={cx(styles.tilt, hero && styles.hero, className)} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
      <div ref={card} className={styles.card} style={{ ...(palette ? cardVars(palette) : null), ...style }}>
        <i className={styles.blob} />
        <i className={styles.blob} />
        {backdrop}
        <div className={styles.in}>{children}</div>
        {overlay}
      </div>
    </div>
  )
}

/** A row inside a Card: children pushed to both ends. */
export function CardRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(styles.row, className)}>{children}</div>
}
