import { useState } from 'react'
import { money } from '../../../format'
import { cx } from '../../../ui'
import styles from './charts.module.css'

export type Slice = { id: string; name: string; color: string; /** Integer cents; the sign is ignored. */ value: number }

type Props = {
  slices: Slice[]
  /** A second, inner ring: the groups the slices belong to. Same order as the slices. */
  inner?: Slice[]
  /** Caption under the centre number when nothing is hovered. */
  caption?: string
  format?: (cents: number) => string
  /** Click a slice or its row: drill down. */
  onSelect?: (id: string) => void
  /** Show at most this many rows beside the ring (small cards). */
  rows?: number
  'aria-label': string
  className?: string
}

/** A ring of parts of a whole, with its legend as a list of rows you can hover, focus and press. */
export function Donut({ slices, inner, caption = 'Total', format = money, onSelect, rows, className, ...rest }: Props) {
  const [active, setActive] = useState<string | null>(null)
  const total = slices.reduce((a, s) => a + Math.abs(s.value), 0)
  const gap = slices.length > 1 ? 0.7 : 0
  const hot = slices.find((s) => s.id === active)
  const pcts = slices.map((s) => (total ? (Math.abs(s.value) / total) * 100 : 0))
  const starts = pcts.map((_, i) => pcts.slice(0, i).reduce((a, b) => a + b, 0))
  return (
    <div className={cx(styles.donut, className)}>
      <div className={styles.ring}>
        <svg viewBox="0 0 100 100" role="img" aria-label={rest['aria-label']}>
          {total === 0 && <circle className={styles.ringEmpty} cx="50" cy="50" r="39" />}
          {slices.map((s, i) => {
            const pct = pcts[i]
            const start = starts[i]
            return pct > 0 && (
              <circle
                key={s.id}
                className={styles.slice}
                data-on={active === s.id || undefined}
                data-dim={(active != null && active !== s.id) || undefined}
                cx="50" cy="50" r="39" pathLength="100"
                stroke={s.color}
                strokeDasharray={`${Math.max(0.3, pct - gap)} 100`}
                strokeDashoffset={-start}
                onPointerEnter={() => setActive(s.id)}
                onPointerLeave={() => setActive(null)}
                onClick={() => onSelect?.(s.id)}
              />
            )
          })}
          {inner?.map((s, i) => {
            const all = inner.reduce((a, x) => a + Math.abs(x.value), 0)
            const pct = all ? (Math.abs(s.value) / all) * 100 : 0
            const start = inner.slice(0, i).reduce((a, x) => a + (all ? (Math.abs(x.value) / all) * 100 : 0), 0)
            return pct > 0 && <circle key={s.id} className={styles.innerSlice} cx="50" cy="50" r="28.5" pathLength="100" stroke={s.color} strokeDasharray={`${Math.max(0.3, pct - gap)} 100`} strokeDashoffset={-start}><title>{s.name}</title></circle>
          })}
        </svg>
        <div className={styles.centre} aria-hidden="true">
          <b data-money="">{format(hot ? Math.abs(hot.value) : total)}</b>
          <span>{hot ? `${hot.name} · ${total ? Math.round((Math.abs(hot.value) / total) * 100) : 0}%` : caption}</span>
        </div>
      </div>
      <ul className={styles.parts}>
        {slices.slice(0, rows).map((s) => {
          const body = <><i style={{ background: s.color }} /><span>{s.name}</span><em data-money="">{format(Math.abs(s.value))}</em></>
          return (
            <li key={s.id} data-on={active === s.id || undefined} onPointerEnter={() => setActive(s.id)} onPointerLeave={() => setActive(null)}>
              {onSelect ? <button type="button" onFocus={() => setActive(s.id)} onBlur={() => setActive(null)} onClick={() => onSelect(s.id)}>{body}</button> : <div>{body}</div>}
            </li>
          )
        })}
        {rows != null && slices.length > rows && <li className={styles.more}>and {slices.length - rows} more</li>}
      </ul>
    </div>
  )
}
