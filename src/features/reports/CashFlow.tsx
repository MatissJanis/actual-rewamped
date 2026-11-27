import type { CashFlowWidget } from '@actual-app/core/types/models'
import { money } from '../../format'
import { AnimatedNumber, ColumnHeader, Pane, Skeleton, Stats, Switch, Table, TableCell, TableHeader, TableRow, useGo } from '../../ui'
import { Legend, XYChart } from './charts'
import type { Series } from './charts'
import { cashFlow, cond, dateBetween, drillFor, useReport, useRange, useWidgetMeta } from './data'
import { Filters, Missing, RangeControl, ReportHeader } from './parts'
import styles from './parts.module.css'

type Meta = Partial<NonNullable<CashFlowWidget['meta']>>
type Data = Awaited<ReturnType<typeof cashFlow>>

function useCashFlow(meta: Meta) {
  const [start, end] = useRange(meta.timeFrame)
  return useReport('cash-flow', { start, end, conditions: meta.conditions, conditionsOp: meta.conditionsOp }, cashFlow)
}

const series = (data: Data, balance: boolean): Series[] => [
  { name: 'Income', color: 'var(--group-income)', type: 'bar', values: data.points.map((p) => p.income) },
  { name: 'Expenses', color: 'var(--group-7)', type: 'bar', values: data.points.map((p) => p.expense) },
  ...(balance ? [{ name: 'Balance', color: 'var(--ink)', values: data.points.map((p) => p.balance) }] : []),
]
const describe = (d: Data) => `Cash flow: ${money(d.income)} in and ${money(-d.expense)} out, net ${money(d.income + d.expense, { sign: true })}. Use the arrow keys to inspect each period.`

export function CashFlowCard({ widget, tall }: { widget: CashFlowWidget; tall: boolean }) {
  const { data } = useCashFlow(widget.meta ?? {})
  if (!data) return <Skeleton />
  const net = data.income + data.expense
  return (
    <>
      <div className={styles.row}>
        <span data-money=""><AnimatedNumber className={styles.figure} value={net} format={(n) => money(n, { sign: true })} /></span>
        <span data-money="" className={styles.pair}><i style={{ background: 'var(--group-income)' }} />{money(data.income)}<i style={{ background: 'var(--group-7)' }} />{money(-data.expense)}</span>
      </div>
      <div className={styles.grow}>
        <XYChart aria-label={describe(data)} labels={data.points.map((p) => p.label)} titles={data.points.map((p) => p.title)} series={series(data, false)} stacked totalLabel="Net" bare={!tall} />
      </div>
    </>
  )
}

export function CashFlowScreen() {
  const { meta, update, state } = useWidgetMeta<CashFlowWidget>('cash-flow-card')
  const { data } = useCashFlow(meta)
  const go = useGo()
  if (state === 'missing') return <Missing />
  const showBalance = meta.showBalance ?? true
  const open = (start: string, end: string) => go(drillFor(meta, [cond('account', 'onBudget', ''), ...dateBetween(start, end)]))
  return (
    <>
      <ReportHeader title={meta.name || 'Cash flow'} onRename={(name) => update({ name })}>
        <RangeControl value={meta.timeFrame} onChange={(timeFrame) => update({ timeFrame })} />
        <Switch isSelected={showBalance} onChange={(v) => update({ showBalance: v })}>Balance</Switch>
        <Filters conditions={meta.conditions} conditionsOp={meta.conditionsOp} onChange={update} />
      </ReportHeader>
      <Pane main className={styles.chartPane}>
        {!data ? <Skeleton /> : (
          <>
            <Stats
              items={[
                { label: 'Net', main: true, negative: data.income + data.expense < 0, value: <span data-money=""><AnimatedNumber value={data.income + data.expense} format={(n) => money(n, { sign: true })} /></span> },
                { label: 'Income', value: <span data-money="">{money(data.income)}</span> },
                { label: 'Expenses', value: <span data-money="">{money(data.expense)}</span> },
                { label: 'Transfers', value: <span data-money="">{money(data.transfers)}</span> },
                { label: 'Balance', value: <span data-money="">{money(data.balance)}</span> },
              ]}
            />
            <div className={styles.chartLg}>
              <XYChart aria-label={describe(data)} labels={data.points.map((p) => p.label)} titles={data.points.map((p) => p.title)} series={series(data, showBalance)} stacked totalLabel="Net" onSelect={(i) => open(data.points[i].start, data.points[i].end)} />
            </div>
            <Legend items={series(data, showBalance)} />
          </>
        )}
      </Pane>
      <Pane>
        <Table columns="minmax(110px, 1.3fr) repeat(5, minmax(84px, 1fr))" aria-label="Cash flow by period">
          <TableHeader>
            <ColumnHeader>Period</ColumnHeader>
            <ColumnHeader numeric>Income</ColumnHeader>
            <ColumnHeader numeric>Expenses</ColumnHeader>
            <ColumnHeader numeric>Transfers</ColumnHeader>
            <ColumnHeader numeric>Net</ColumnHeader>
            <ColumnHeader numeric>Balance</ColumnHeader>
          </TableHeader>
          {data?.points.toReversed().map((p) => (
            <TableRow key={p.key} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open(p.start, p.end)} onClick={() => open(p.start, p.end)}>
              <TableCell strong>{p.title}</TableCell>
              <TableCell data-money="" numeric className={styles.pos}>{money(p.income)}</TableCell>
              <TableCell data-money="" numeric muted>{money(p.expense)}</TableCell>
              <TableCell data-money="" numeric muted>{money(p.transfers)}</TableCell>
              <TableCell data-money="" numeric className={p.income + p.expense < 0 ? styles.neg : undefined}>{money(p.income + p.expense, { sign: true })}</TableCell>
              <TableCell data-money="" numeric strong>{money(p.balance)}</TableCell>
            </TableRow>
          ))}
        </Table>
      </Pane>
    </>
  )
}
