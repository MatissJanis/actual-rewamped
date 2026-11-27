import { useState } from 'react'
import type { NetWorthWidget } from '@actual-app/core/types/models'
import { usePrefs } from '../../data'
import { money } from '../../format'
import { AnimatedNumber, Link, Meter, Pane, Select, Skeleton, Table, TableCell, TableHeader, TableRow, ColumnHeader, groupColor, useGo } from '../../ui'
import { Legend, XYChart } from './charts'
import type { Series } from './charts'
import { dateBetween, drillFor, netWorth, useReport, useRange, useWidgetMeta } from './data'
import { Drench, Filters, Missing, RangeControl, ReportHeader, Segmented } from './parts'
import styles from './parts.module.css'

type Meta = Partial<NonNullable<NetWorthWidget['meta']>>

function useNetWorth(meta: Meta) {
  const { data: prefs } = usePrefs()
  const [start, end] = useRange(meta.timeFrame)
  return useReport('net-worth', { start, end, conditions: meta.conditions, conditionsOp: meta.conditionsOp, interval: meta.interval ?? 'Monthly', firstDow: prefs?.firstDayOfWeekIdx }, netWorth)
}

/** One bar series per account: the eight largest keep their own colour, the rest fold into "Other". */
function stackOf(data: Awaited<ReturnType<typeof netWorth>>): Series[] {
  const ranked = data.accounts.toSorted((a, b) => Math.abs(b.balance) - Math.abs(a.balance))
  const kept = ranked.slice(0, ranked.length > 8 ? 7 : 8)
  const rest = ranked.slice(kept.length)
  return [
    ...kept.map((a) => ({ name: a.name, color: groupColor(a.hue), type: 'bar' as const, values: data.points.map((p) => p.byAccount[a.id] ?? 0) })),
    ...(rest.length ? [{ name: `Other (${rest.length})`, color: 'var(--ink-3)', type: 'bar' as const, values: data.points.map((p) => rest.reduce((sum, a) => sum + (p.byAccount[a.id] ?? 0), 0)) }] : []),
  ]
}

/** The headline number, how it moved, and the curve (or, on a dashboard card set to "By account", the stacked bars). Scrubbing the curve moves the number. */
function Figure({ meta, onColor, size }: { meta: Meta; onColor?: boolean; size: 'card' | 'tall' | 'screen' }) {
  const { data } = useNetWorth(meta)
  const [at, setAt] = useState<number | null>(null)
  if (!data) return <Skeleton />
  const points = data.points
  const p = points[at ?? points.length - 1]
  const first = points[0]
  if (!p) return <p className={styles.quiet}>No transactions in this range yet.</p>
  const diff = p.net - first.net
  const byAccount = meta.mode === 'stacked' && size !== 'screen' // the report screen shows the stack in its own pane
  return (
    <>
      <AnimatedNumber className={size === 'screen' ? styles.figureXl : styles.figure} value={p.net} from={first.net} duration={at == null ? 900 : 120} />
      <span data-money="" className={styles.delta} data-on-color={onColor || undefined}>
        {at != null && at > 0 ? `${p.title} · ` : ''}{diff < 0 ? '▼' : '▲'} {money(Math.abs(diff))} since {first.title}
      </span>
      <div className={styles.grow}>
        <XYChart
          aria-label={`Net worth went from ${money(first.net)} to ${money(points[points.length - 1].net)} between ${first.title} and ${points[points.length - 1].title}. Use the arrow keys to inspect each point.`}
          labels={points.map((x) => x.label)}
          stacked={byAccount}
          series={byAccount ? stackOf(data) : [{ name: 'Net worth', color: onColor ? 'var(--on-color)' : 'var(--accent)', type: 'area', values: points.map((x) => x.net) }]}
          onColor={onColor}
          bare={size === 'card'}
          tooltip={false}
          onIndex={setAt}
        />
      </div>
    </>
  )
}

export function NetWorthCard({ widget, tall, hero }: { widget: NetWorthWidget; tall: boolean; hero?: boolean }) {
  return <Figure meta={widget.meta ?? {}} onColor={hero} size={tall ? 'tall' : 'card'} />
}

export function NetWorthScreen() {
  const { meta, update, state } = useWidgetMeta<NetWorthWidget>('net-worth-card')
  const { data } = useNetWorth(meta)
  const go = useGo()
  if (state === 'missing') return <Missing />
  const open = (start: string, end: string) => go(drillFor(meta, [...dateBetween(start, end)]))
  const stack = data ? stackOf(data) : []
  const top = Math.max(1, ...(data?.accounts.map((a) => Math.abs(a.balance)) ?? []))
  return (
    <>
      <ReportHeader title={meta.name || 'Net worth'} onRename={(name) => update({ name })}>
        <RangeControl value={meta.timeFrame} onChange={(timeFrame) => update({ timeFrame })} />
        <Select aria-label="Interval" items={(['Daily', 'Weekly', 'Monthly', 'Yearly'] as const).map((i) => ({ id: i, label: i }))} value={meta.interval ?? 'Monthly'} onChange={(interval) => update({ interval })} />
        <Segmented aria-label="Chart" items={[{ id: 'trend', label: 'Trend' }, { id: 'stacked', label: 'By account' }]} value={meta.mode ?? 'trend'} onChange={(mode) => update({ mode })} />
        <Filters conditions={meta.conditions} conditionsOp={meta.conditionsOp} onChange={update} />
      </ReportHeader>
      <Drench hero className={styles.heroPanel}>
        <span className={styles.drenchLabel}>Net worth</span>
        <Figure meta={meta} onColor size="screen" />
      </Drench>
      {meta.mode === 'stacked' && data && (
        <Pane className={styles.chartPane}>
          <div>
            <h2 className={styles.h2}>By account</h2>
            <p className={styles.sub}>Each account's balance at the end of every period. Debts hang below the line.</p>
          </div>
          <div className={styles.chartLg}>
            <XYChart
              aria-label={`Net worth by account, ${data.points.length} periods. Use the arrow keys to inspect each one.`}
              labels={data.points.map((p) => p.label)}
              titles={data.points.map((p) => p.title)}
              stacked
              totalLabel="Net worth"
              series={stack}
              onSelect={(i) => open(data.points[i].start, data.points[i].end)}
            />
          </div>
          <Legend items={stack} />
        </Pane>
      )}
      <Pane main>
        <Table columns="minmax(130px, 1.4fr) repeat(4, minmax(100px, 1fr))" aria-label="Net worth by interval">
          <TableHeader>
            <ColumnHeader>Period</ColumnHeader>
            <ColumnHeader numeric>Assets</ColumnHeader>
            <ColumnHeader numeric>Debt</ColumnHeader>
            <ColumnHeader numeric>Net worth</ColumnHeader>
            <ColumnHeader numeric>Change</ColumnHeader>
          </TableHeader>
          {data?.points.toReversed().map((p) => (
            <TableRow key={p.key} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open(p.start, p.end)} onClick={() => open(p.start, p.end)}>
              <TableCell strong>{p.title}</TableCell>
              <TableCell data-money="" numeric muted>{money(p.assets)}</TableCell>
              <TableCell data-money="" numeric muted>{money(p.debt)}</TableCell>
              <TableCell data-money="" numeric strong>{money(p.net)}</TableCell>
              <TableCell data-money="" numeric className={p.change < 0 ? styles.neg : styles.pos}>{money(p.change, { sign: true })}</TableCell>
            </TableRow>
          ))}
        </Table>
      </Pane>
      <Pane padded>
        <h2 className={styles.h2}>What it is made of</h2>
        <p className={styles.sub}>Account balances at the end of the range.</p>
        <ul className={styles.barList} data-columns>
          {data?.accounts.toSorted((a, b) => Math.abs(b.balance) - Math.abs(a.balance)).map((a) => (
            <li key={a.id}>
              <Link to={`/accounts/${a.id}`}>
                <span>{a.name}</span>
                <em data-money="" className={a.balance < 0 ? styles.neg : undefined}>{money(a.balance)}</em>
                <Meter value={Math.abs(a.balance) / top} color={a.balance < 0 ? 'var(--group-7)' : 'var(--accent)'} />
              </Link>
            </li>
          ))}
        </ul>
      </Pane>
    </>
  )
}
