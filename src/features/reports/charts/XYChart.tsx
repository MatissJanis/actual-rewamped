import { useId, useState } from 'react'
import type { CSSProperties } from 'react'
import { money } from '../../../format'
import { cx } from '../../../ui'
import styles from './charts.module.css'
import { compact, niceTicks, smooth, useSize } from './util'

export type Series = {
  name: string
  /** Any CSS colour, normally a token (`var(--group-1)`). */
  color: string
  /** One value per label, integer cents. `null` leaves a gap (a day that has not happened yet). */
  values: (number | null)[]
  /** Default `line`. Bars always include zero on the axis. */
  type?: 'line' | 'area' | 'bar'
  /** A reference line (average, budget, last month). */
  dashed?: boolean
}

type Props = {
  /** Short x-axis labels, one per point. */
  labels: string[]
  /** Longer names for the tooltip heading (`November 2026`). Defaults to `labels`. */
  titles?: string[]
  series: Series[]
  /** Stack the bar series instead of grouping them side by side. */
  stacked?: boolean
  format?: (cents: number) => string
  /** Y-axis labels. Defaults to compact money (`1.2K`). */
  tickFormat?: (value: number) => string
  /** Drawn on a drenched panel: light ink, no y axis. */
  onColor?: boolean
  /** No axes at all, for small cards. */
  bare?: boolean
  /** Off when the host shows the scrubbed value itself (the hero number). */
  tooltip?: boolean
  /** Called while scrubbing with the point under the pointer, `null` when it leaves. */
  onIndex?: (index: number | null) => void
  /** Name of the stacked bars' sum in the tooltip. Default `Total`. */
  totalLabel?: string
  /** Click or Enter on a point: drill down. */
  onSelect?: (index: number) => void
  'aria-label': string
  className?: string
}

const barPath = (x: number, w: number, base: number, end: number, r: number) => {
  const s = Math.sign(end - base)
  r = Math.min(r, w / 2, Math.abs(end - base))
  return `M${x},${base}V${end - s * r}Q${x},${end} ${x + r},${end}H${x + w - r}Q${x + w},${end} ${x + w},${end - s * r}V${base}Z`
}

/**
 * Lines, areas and bars (grouped or stacked) over one shared axis, in the prototype's hand: smooth curves,
 * rounded bars growing from the baseline, a scrub rule with a tooltip. Fills its container; give that a height.
 * Keyboard: focus the chart, then arrows scrub, Enter drills down.
 */
export function XYChart({ labels, titles, series, stacked, format = money, tickFormat = compact, onColor, bare, tooltip = true, totalLabel = 'Total', onIndex, onSelect, className, ...rest }: Props) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const [active, setActive] = useState<number | null>(null)
  const id = useId()
  const n = labels.length
  const bars = series.filter((s) => s.type === 'bar')
  const lines = series.filter((s) => s.type !== 'bar')
  const axis = !bare && !onColor

  const pad = bare ? { l: 3, r: 3, t: 6, b: 3 } : { l: axis ? 48 : 16, r: 16, t: 12, b: 28 }
  const plotW = Math.max(1, w - pad.l - pad.r)
  const plotH = Math.max(1, h - pad.t - pad.b)

  // ---- y domain
  const col = (i: number) => {
    const vs = bars.map((s) => s.values[i] ?? 0)
    return stacked ? [vs.filter((v) => v > 0).reduce((a, b) => a + b, 0), vs.filter((v) => v < 0).reduce((a, b) => a + b, 0)] : vs
  }
  const all = [...lines.flatMap((s) => s.values.filter((v): v is number => v != null)), ...(bars.length ? [0, ...labels.flatMap((_, i) => col(i))] : [])]
  let lo = all.length ? Math.min(...all) : 0
  let hi = all.length ? Math.max(...all) : 1
  if (!bars.length) {
    const span = hi - lo || Math.abs(hi) || 100
    // an area that starts near the floor reads better standing on zero
    lo = lo >= 0 && lo < span * 0.6 && lines.some((s) => s.type === 'area' || lo === 0) ? 0 : lo - span * 0.08
    hi += span * 0.08
  }
  const ticks = axis ? niceTicks(lo, hi, h < 240 ? 3 : 4) : []
  if (ticks.length) {
    lo = Math.min(lo, ticks[0])
    hi = Math.max(hi, ticks[ticks.length - 1])
  }
  if (hi === lo) hi = lo + 1

  const band = plotW / Math.max(1, n)
  const inset = bare ? 0 : 18
  const X = (i: number) => (bars.length ? pad.l + band * (i + 0.5) : n > 1 ? pad.l + inset + (i * (plotW - inset * 2)) / (n - 1) : pad.l + plotW / 2)
  const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * plotH
  const base = Y(Math.max(lo, Math.min(0, hi)))

  function point(i: number | null) {
    setActive(i)
    onIndex?.(i)
  }
  const indexAt = (clientX: number) => {
    const x = clientX - ref.current!.getBoundingClientRect().left
    const i = bars.length ? Math.floor((x - pad.l) / band) : n > 1 ? Math.round(((x - pad.l - inset) / (plotW - inset * 2)) * (n - 1)) : 0
    return Math.max(0, Math.min(n - 1, i))
  }

  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 58))))
  const barW = stacked ? Math.min(band * 0.62, 46) : Math.min((band * 0.74 - (bars.length - 1) * 2) / Math.max(1, bars.length), 40)
  const tipRows = active == null ? [] : series.map((s) => ({ ...s, v: s.values[active] })).filter((s) => s.v != null && (series.length <= 6 || s.v !== 0)).slice(0, 9)

  return (
    <div ref={ref} className={cx(styles.chart, onColor && styles.onColor, className)}>
      {w > 0 && n > 0 && (
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={rest['aria-label']}
          tabIndex={0}
          className={cx(styles.svg, onSelect && styles.clickable)}
          onPointerMove={(e) => point(indexAt(e.clientX))}
          onPointerLeave={() => point(null)}
          onBlur={() => point(null)}
          onClick={(e) => onSelect?.(indexAt(e.clientX))}
          onKeyDown={(e) => {
            const at = active ?? n - 1
            if (e.key === 'ArrowLeft') point(active == null ? at : Math.max(0, at - 1))
            else if (e.key === 'ArrowRight') point(active == null ? at : Math.min(n - 1, at + 1))
            else if (e.key === 'Home') point(0)
            else if (e.key === 'End') point(n - 1)
            else if (e.key === 'Escape') point(null)
            else if (e.key === 'Enter' && active != null) onSelect?.(active)
            else return
            e.preventDefault()
          }}
        >
          <defs>
            {lines.map((s, k) => s.type === 'area' && (
              <linearGradient key={k} id={`${id}a${k}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={s.color} stopOpacity={onColor ? 0.34 : 0.26} />
                <stop offset="1" stopColor={s.color} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>

          {ticks.map((t) => (
            <g key={t}>
              <line className={cx(styles.grid, t === 0 && styles.zero)} x1={pad.l} x2={w - pad.r} y1={Y(t)} y2={Y(t)} />
              <text data-money="" className={styles.tick} x={pad.l - 8} y={Y(t)} dy="0.32em" textAnchor="end">{tickFormat(t)}</text>
            </g>
          ))}
          {!axis && bars.length > 0 && lo < 0 && <line className={cx(styles.grid, styles.zero)} x1={pad.l} x2={w - pad.r} y1={base} y2={base} />}

          {active != null && bars.length > 0 && <rect className={styles.band} x={X(active) - band / 2 + 2} width={Math.max(0, band - 4)} y={pad.t - 4} height={plotH + 8} rx="8" />}

          {bars.length > 0 && labels.map((_, i) => {
            let up = 0
            let down = 0
            return (
              <g key={i} className={styles.bars} data-dim={active != null && active !== i ? '' : undefined} style={{ '--n': Math.min(i, 24), transformOrigin: `0 ${base}px` } as CSSProperties}>
                {bars.map((s, k) => {
                  const v = s.values[i] ?? 0
                  if (!v) return null
                  if (!stacked) return <path key={k} d={barPath(X(i) - (bars.length * (barW + 2) - 2) / 2 + k * (barW + 2), barW, base, Y(v), 6)} fill={s.color} />
                  const from = v > 0 ? up : down
                  if (v > 0) up += v
                  else down += v
                  // a 2px surface gap between stacked segments
                  const gap = from !== 0 ? Math.sign(v) * -2 : 0
                  return <path key={k} d={barPath(X(i) - barW / 2, barW, Y(from) + gap, Y(from + v), 4)} fill={s.color} />
                })}
              </g>
            )
          })}

          {lines.map((s, k) => {
            const pts = s.values.map((v, i): [number, number] | null => (v == null ? null : [X(i), Y(v)]))
            const solid = pts.filter((p) => p != null)
            const d = smooth(pts)
            return (
              <g key={k}>
                {s.type === 'area' && solid.length > 1 && <path className={styles.area} fill={`url(#${id}a${k})`} d={`${smooth(solid)} L${solid[solid.length - 1][0]},${base} L${solid[0][0]},${base} Z`} />}
                <path className={cx(styles.line, s.dashed && styles.dashed)} stroke={s.color} d={d} pathLength={s.dashed ? undefined : 1} />
                {solid.length === 1 && <circle cx={solid[0][0]} cy={solid[0][1]} r="3.5" fill={s.color} />}
              </g>
            )
          })}

          {active != null && lines.length > 0 && <line className={styles.rule} x1={X(active)} x2={X(active)} y1={pad.t - 6} y2={pad.t + plotH + 4} />}
          {active != null && lines.map((s, k) => s.values[active] != null && <circle key={k} className={styles.dot} cx={X(active)} cy={Y(s.values[active])} r={bare ? 4 : 5.5} fill={s.color} />)}

          {!bare && labels.map((l, i) => (n - 1 - i) % every === 0 && (
            <text key={i} className={cx(styles.tick, active === i && styles.tickOn)} x={X(i)} y={h - 8} textAnchor="middle">{l}</text>
          ))}
        </svg>
      )}
      {tooltip && active != null && (
        <div className={styles.tip} role="status" style={{ left: X(active), top: pad.t, transform: `translateX(${X(active) > w / 2 ? 'calc(-100% - 14px)' : '14px'})` }}>
          <b>{titles?.[active] ?? labels[active]}</b>
          {tipRows.map((s) => (
            <span key={s.name} className={styles.tipRow}><i style={{ background: s.color }} />{s.name}<em data-money="">{format(s.v!)}</em></span>
          ))}
          {stacked && bars.length > 1 && <span className={cx(styles.tipRow, styles.tipTotal)}>{totalLabel}<em data-money="">{format(bars.reduce((a, s) => a + (s.values[active] ?? 0), 0))}</em></span>}
        </div>
      )}
    </div>
  )
}

/** Names the series under a chart. Always shown for two or more series, so identity is never colour alone. */
export function Legend({ items, onColor }: { items: { name: string; color: string; dashed?: boolean }[]; onColor?: boolean }) {
  return (
    <ul className={cx(styles.legend, onColor && styles.onColor)}>
      {items.map((s) => (
        <li key={s.name}><i style={{ background: s.color }} data-dashed={s.dashed || undefined} />{s.name}</li>
      ))}
    </ul>
  )
}
