import { useState } from 'react'
import { money } from '../../../format'
import { cx } from '../../../ui'
import styles from './charts.module.css'
import { useSize } from './util'

export type SankeyNode = { id: string; name: string; /** 0 is the leftmost layer. */ column: number; color: string }
export type SankeyFlow = { from: string; to: string; /** Integer cents, positive. */ value: number }

type Props = {
  nodes: SankeyNode[]
  flows: SankeyFlow[]
  format?: (cents: number) => string
  /** Press a node (or Enter on it): drill down. */
  onSelect?: (id: string) => void
  /** Small card: no names beside the nodes. */
  bare?: boolean
  'aria-label': string
}

const NODE = 12
const GAP = 8

/**
 * A flow diagram: layers of nodes left to right, joined by ribbons as thick as the money they carry.
 * Fills its container. Nodes are focusable; hovering or focusing one lights up its ribbons and names the amount.
 */
export function Sankey({ nodes, flows, format = money, onSelect, bare, ...rest }: Props) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const [hot, setHot] = useState<string | null>(null)
  const columns = Math.max(1, ...nodes.map((n) => n.column + 1))
  const size = (id: string) => Math.max(flows.filter((f) => f.to === id).reduce((a, f) => a + f.value, 0), flows.filter((f) => f.from === id).reduce((a, f) => a + f.value, 0))
  const byColumn = Array.from({ length: columns }, (_, c) => nodes.filter((n) => n.column === c))
  const padR = bare ? 2 : Math.min(150, w * 0.2)
  const top = 6
  const plotH = Math.max(1, h - top * 2)
  // one scale for every layer, set by the layer that needs the most room
  const scale = Math.min(...byColumn.filter((col) => col.length).map((col) => (plotH - GAP * (col.length - 1)) / Math.max(1, col.reduce((a, n) => a + size(n.id), 0))))
  const X = (c: number) => 2 + (columns > 1 ? (c * (w - padR - NODE - 4)) / (columns - 1) : 0)
  const box = new Map<string, { x: number; y: number; h: number; out: number; in: number; node: SankeyNode }>()
  byColumn.forEach((col, c) => {
    const total = col.reduce((a, n) => a + size(n.id) * scale, 0) + GAP * (col.length - 1)
    let y = top + (plotH - total) / 2
    for (const node of col) {
      const height = Math.max(1.5, size(node.id) * scale)
      box.set(node.id, { x: X(c), y, h: height, out: 0, in: 0, node })
      y += height + GAP
    }
  })
  const ribbons = flows.flatMap((f) => {
    const a = box.get(f.from)
    const b = box.get(f.to)
    if (!a || !b || f.value <= 0) return []
    const t = f.value * scale
    const [y0, y1] = [a.y + a.out, b.y + b.in]
    a.out += t
    b.in += t
    const [x0, x1] = [a.x + NODE, b.x]
    const mx = (x0 + x1) / 2
    return [{ ...f, color: (b.node.column > 1 || a.node.color === 'var(--ink-3)' ? b : a).node.color, d: `M${x0},${y0}C${mx},${y0} ${mx},${y1} ${x1},${y1}V${y1 + t}C${mx},${y1 + t} ${mx},${y0 + t} ${x0},${y0 + t}Z` }]
  })
  const hotBox = hot ? box.get(hot) : undefined

  return (
    <div ref={ref} className={styles.chart}>
      {w > 0 && (
        <svg width={w} height={h} role="group" aria-label={rest['aria-label']} className={cx(styles.svg, styles.sankey)}>
          {ribbons.map((r) => <path key={`${r.from}>${r.to}`} className={styles.ribbon} d={r.d} fill={r.color} data-on={hot === r.from || hot === r.to || undefined} data-dim={(hot != null && hot !== r.from && hot !== r.to) || undefined} />)}
          {[...box.values()].map(({ x, y, h: height, node }) => (
            <g
              key={node.id}
              className={styles.flowNode}
              tabIndex={0}
              role={onSelect ? 'button' : 'img'}
              aria-label={`${node.name}: ${format(size(node.id))}`}
              onPointerEnter={() => setHot(node.id)}
              onPointerLeave={() => setHot(null)}
              onFocus={() => setHot(node.id)}
              onBlur={() => setHot(null)}
              onClick={() => onSelect?.(node.id)}
              onKeyDown={(e) => e.key === 'Enter' && onSelect?.(node.id)}
            >
              <rect x={x} y={y} width={NODE} height={height} rx={Math.min(4, height / 2)} fill={node.color} />
              {!bare && height >= 13 && <text className={styles.flowLabel} x={x + NODE + 7} y={y + height / 2} dy="0.34em">{node.name}</text>}
            </g>
          ))}
        </svg>
      )}
      {hotBox && (
        <div className={styles.tip} role="status" style={{ left: hotBox.x, top: Math.max(0, hotBox.y - 8), transform: `translateX(${hotBox.x > w / 2 ? 'calc(-100% - 10px)' : `${NODE + 10}px`})` }}>
          <b>{hotBox.node.name}</b>
          <span className={styles.tipRow}><i style={{ background: hotBox.node.color }} />Total<em data-money="">{format(size(hotBox.node.id))}</em></span>
        </div>
      )}
    </div>
  )
}
