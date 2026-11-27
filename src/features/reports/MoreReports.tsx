import { useState } from 'react'
import type { AgeOfMoneyWidget, BalanceForecastWidget, BudgetAnalysisWidget, CrossoverWidget, SankeyWidget } from '@actual-app/core/types/models'
import { useAccounts, useCategories, usePrefs } from '../../data'
import { money, months } from '../../format'
import { AmountInput, AnimatedNumber, Button, Checkbox, ColumnHeader, Icon, Pane, Popover, PopoverTrigger, Select, Skeleton, Stats, Switch, Table, TableCell, TableHeader, TableRow, TextField, groupColor, useGo } from '../../ui'
import { Legend, Sankey, XYChart } from './charts'
import type { Series } from './charts'
import { cond, dateBetween, drillFor, useRange, useReport, useWidgetMeta } from './data'
import { ageOfMoney, budgetAnalysis, crossover, forecast, sankey } from './projections'
import { Filters, Missing, RangeControl, ReportHeader, Segmented } from './parts'
import styles from './parts.module.css'

// The reports Actual ships as experimental (budget analysis, balance forecast, Sankey) and its two newer
// regular ones (crossover point, age of money): a dashboard card and a full screen for each.

// ---------------------------------------------------------------- small controls

/** Tick several things in a popover. An empty selection can mean "all": the caller decides and says so in `label`. */
function Checklist({ label, groups, value, onChange }: { label: string; groups: { title?: string; items: { id: string; label: string }[] }[]; value: string[]; onChange: (ids: string[]) => void }) {
  const set = new Set(value)
  return (
    <PopoverTrigger>
      <Button>{label}<Icon name="down" size={14} /></Button>
      <Popover aria-label={label} placement="bottom start">
        <div className={styles.checklist}>
          {groups.map((g, i) => (
            <div key={g.title ?? i} role="group" aria-label={g.title}>
              {g.title && <b>{g.title}</b>}
              {g.items.map((it) => (
                <Checkbox key={it.id} isSelected={set.has(it.id)} onChange={(on) => onChange(on ? [...value, it.id] : value.filter((v) => v !== it.id))}>{it.label}</Checkbox>
              ))}
            </div>
          ))}
        </div>
      </Popover>
    </PopoverTrigger>
  )
}

/** A percentage typed as `4` or `4.5`, stored as a fraction (0.045). Empty clears it when `optional`. */
function Percent({ label, value, onChange, optional }: { label: string; value: number | null | undefined; onChange: (v: number | null) => void; optional?: boolean }) {
  const shown = value == null ? '' : String(Math.round(value * 10000) / 100)
  const [text, setText] = useState<string | null>(null)
  const commit = () => {
    if (text == null) return
    const n = parseFloat(text.replace(',', '.'))
    if (Number.isFinite(n)) onChange(n / 100)
    else if (optional && !text.trim()) onChange(null)
    setText(null)
  }
  return <TextField label={label} className={styles.percent} inputMode="decimal" placeholder={optional ? 'from history' : undefined} value={text ?? shown} onChange={setText} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
}

// ---------------------------------------------------------------- budget analysis

type BudgetMeta = Partial<NonNullable<BudgetAnalysisWidget['meta']>>
function useBudgetAnalysis(meta: BudgetMeta) {
  const [start, end] = useRange(meta.timeFrame)
  const { data } = useReport('budget-analysis', { start, end, conditions: meta.conditions, conditionsOp: meta.conditionsOp, showHiddenCategories: meta.showHiddenCategories }, budgetAnalysis)
  if (!data) return null
  const type = meta.graphType === 'Line' ? ('line' as const) : ('bar' as const)
  const series: Series[] = [
    ...(meta.balanceOnly ? [] : [{ name: 'Budgeted', color: 'var(--accent)', type, values: data.points.map((p) => p.budgeted) }, { name: 'Spent', color: 'var(--group-2)', type, values: data.points.map((p) => p.spent) }]),
    ...(meta.balanceOnly || (meta.showBalance ?? true) ? [{ name: 'Balance', color: 'var(--ink)', values: data.points.map((p) => p.balance) }] : []),
  ]
  return { data, series, label: `Budgeted ${money(data.budgeted)}, spent ${money(data.spent)}, balance ${money(data.balance)}. Use the arrow keys to inspect each month.` }
}

export function BudgetAnalysisCard({ widget, tall }: { widget: BudgetAnalysisWidget; tall: boolean }) {
  const r = useBudgetAnalysis(widget.meta ?? {})
  if (!r) return <Skeleton />
  const left = r.data.budgeted - r.data.spent
  return (
    <>
      <AnimatedNumber className={styles.figure} value={left} format={(n) => money(n, { sign: true })} />
      <span data-money="" className={styles.delta} data-tone={left < 0 ? 'bad' : 'good'}>{money(r.data.spent)} spent of {money(r.data.budgeted)} budgeted</span>
      <div className={styles.grow}><XYChart aria-label={r.label} labels={r.data.points.map((p) => p.label)} titles={r.data.points.map((p) => p.title)} series={r.series} bare={!tall} /></div>
    </>
  )
}

export function BudgetAnalysisScreen() {
  const { meta, update, state } = useWidgetMeta<BudgetAnalysisWidget>('budget-analysis-card')
  const r = useBudgetAnalysis(meta)
  const go = useGo()
  if (state === 'missing') return <Missing />
  const open = (start: string, end: string) => go(drillFor(meta, [cond('account', 'onBudget', ''), ...dateBetween(start, end)]))
  return (
    <>
      <ReportHeader title={meta.name || 'Budget analysis'} onRename={(name) => update({ name })}>
        <RangeControl value={meta.timeFrame} onChange={(timeFrame) => update({ timeFrame })} />
        <Segmented aria-label="Chart" items={[{ id: 'Bar', label: 'Bars' }, { id: 'Line', label: 'Lines' }]} value={meta.graphType ?? 'Bar'} onChange={(graphType) => update({ graphType })} />
        <Switch isSelected={meta.showBalance ?? true} onChange={(showBalance) => update({ showBalance })}>Balance</Switch>
        <Switch isSelected={!!meta.balanceOnly} onChange={(balanceOnly) => update({ balanceOnly })}>Balance only</Switch>
        <Switch isSelected={!!meta.showHiddenCategories} onChange={(showHiddenCategories) => update({ showHiddenCategories })}>Hidden categories</Switch>
        <Filters conditions={meta.conditions} conditionsOp={meta.conditionsOp} onChange={update} />
      </ReportHeader>
      <Pane main className={styles.chartPane}>
        {!r ? <Skeleton /> : (
          <>
            <Stats
              items={[
                { label: 'Left', main: true, negative: r.data.budgeted < r.data.spent, value: <span data-money=""><AnimatedNumber value={r.data.budgeted - r.data.spent} format={(n) => money(n, { sign: true })} /></span> },
                { label: 'Budgeted', value: <span data-money="">{money(r.data.budgeted)}</span> },
                { label: 'Spent', value: <span data-money="">{money(r.data.spent)}</span> },
                { label: 'Balance now', value: <span data-money="">{money(r.data.balance)}</span> },
              ]}
            />
            <div className={styles.chartLg}><XYChart aria-label={r.label} labels={r.data.points.map((p) => p.label)} titles={r.data.points.map((p) => p.title)} series={r.series} onSelect={(i) => open(r.data.points[i].start, r.data.points[i].end)} /></div>
            <Legend items={r.series} />
          </>
        )}
      </Pane>
      <Pane>
        <Table columns="minmax(130px, 1.4fr) repeat(4, minmax(96px, 1fr))" aria-label="Budget by month">
          <TableHeader>
            <ColumnHeader>Month</ColumnHeader>
            <ColumnHeader numeric>Budgeted</ColumnHeader>
            <ColumnHeader numeric>Spent</ColumnHeader>
            <ColumnHeader numeric>Left</ColumnHeader>
            <ColumnHeader numeric>Balance</ColumnHeader>
          </TableHeader>
          {r?.data.points.toReversed().map((p) => (
            <TableRow key={p.key} tabIndex={0} onClick={() => open(p.start, p.end)} onKeyDown={(e) => e.key === 'Enter' && open(p.start, p.end)}>
              <TableCell strong>{p.title}</TableCell>
              <TableCell data-money="" numeric muted>{money(p.budgeted)}</TableCell>
              <TableCell data-money="" numeric muted>{money(p.spent)}</TableCell>
              <TableCell data-money="" numeric className={p.budgeted < p.spent ? styles.neg : styles.pos}>{money(p.budgeted - p.spent, { sign: true })}</TableCell>
              <TableCell data-money="" numeric strong>{money(p.balance)}</TableCell>
            </TableRow>
          ))}
        </Table>
      </Pane>
    </>
  )
}

// ---------------------------------------------------------------- balance forecast

type ForecastMeta = Partial<NonNullable<BalanceForecastWidget['meta']>>
const horizons = [3, 6, 12, 24].map((n) => ({ id: n, label: `Next ${n} months` }))
/** How far ahead a forecast widget looks: the width of its stored time frame, counted from today. */
const horizon = (meta: ForecastMeta) => (meta.timeFrame ? Math.max(1, months.differenceInCalendarMonths(months.getMonth(meta.timeFrame.end), months.getMonth(meta.timeFrame.start))) : 6)

function useForecast(meta: ForecastMeta) {
  const { data, error } = useReport('forecast', { monthsAhead: horizon(meta), accountIds: meta.accounts, source: meta.source, granularity: meta.granularity, conditions: meta.conditions, conditionsOp: meta.conditionsOp }, forecast)
  return { data, error: error instanceof Error ? error.message : null }
}

export function ForecastCard({ widget, tall }: { widget: BalanceForecastWidget; tall: boolean }) {
  const { data, error } = useForecast(widget.meta ?? {})
  if (error) return <p className={styles.quiet}>{error}</p>
  if (!data) return <Skeleton />
  if (!data.points.length) return <p className={styles.quiet}>Nothing to project: add schedules to see where your balances are heading.</p>
  return (
    <>
      <AnimatedNumber className={styles.figure} value={data.end} from={data.start} />
      <span data-money="" className={styles.delta} data-tone={data.end < data.start ? 'bad' : 'good'}>{money(data.end - data.start, { sign: true })} by {data.points[data.points.length - 1].title}</span>
      <div className={styles.grow}>
        <XYChart aria-label={`Projected balance from ${money(data.start)} to ${money(data.end)}. Use the arrow keys to inspect each point.`} labels={data.points.map((p) => p.label)} titles={data.points.map((p) => p.title)} series={[{ name: 'Projected balance', color: 'var(--accent)', type: 'area', values: data.points.map((p) => p.total) }]} bare={!tall} />
      </div>
    </>
  )
}

export function ForecastScreen() {
  const { meta, update, state } = useWidgetMeta<BalanceForecastWidget>('balance-forecast-card')
  const { data, error } = useForecast(meta)
  const { data: accounts = [] } = useAccounts()
  const { data: prefs } = usePrefs()
  if (state === 'missing') return <Missing />
  const cur = months.currentMonth()
  const picked = meta.accounts ?? []
  // the combined balance always; each account's own line only for a handful you picked (a house next to a current account flattens everything)
  const own = picked.length > 1 && picked.length <= 7 ? (data?.accounts ?? []) : []
  const series: Series[] = data
    ? [{ name: 'All together', color: own.length ? 'var(--ink)' : 'var(--accent)', type: own.length ? 'line' : 'area', values: data.points.map((p) => p.total) }, ...own.map((a) => ({ name: a.name || 'No account', color: groupColor(a.hue), values: data.points.map((p) => p.balances[a.id] ?? null) }))]
    : []
  return (
    <>
      <ReportHeader title={meta.name || 'Balance forecast'} onRename={(name) => update({ name })}>
        <Select aria-label="How far ahead" items={horizons} value={horizons.some((h) => h.id === horizon(meta)) ? horizon(meta) : null} placeholder={`Next ${horizon(meta)} months`} onChange={(n) => update({ timeFrame: { start: cur, end: months.addMonths(cur, n), mode: 'static' } })} />
        <Segmented aria-label="Detail" items={[{ id: 'Daily', label: 'Daily' }, { id: 'Monthly', label: 'Monthly' }]} value={meta.granularity ?? 'Daily'} onChange={(granularity) => update({ granularity })} />
        <Checklist label={picked.length ? `${picked.length} accounts` : 'All accounts'} groups={[{ items: accounts.filter((a) => !a.closed).map((a) => ({ id: a.id, label: a.name })) }]} value={picked} onChange={(ids) => update({ accounts: ids })} />
        {prefs?.budgetType === 'tracking' && <Select aria-label="Based on" items={[{ id: 'schedules', label: 'From schedules' }, { id: 'tracking-budget', label: 'From the budget' }]} value={meta.source ?? 'schedules'} onChange={(source) => update({ source })} />}
        <Filters conditions={meta.conditions} conditionsOp={meta.conditionsOp} onChange={update} />
      </ReportHeader>
      <Pane main className={styles.chartPane}>
        {error ? <p className={styles.quiet}>{error}</p> : !data ? <Skeleton /> : !data.points.length ? <p className={styles.quiet}>Nothing to project. The forecast follows your schedules: add some, or pick accounts that have them.</p> : (
          <>
            <Stats
              items={[
                { label: `By ${data.points[data.points.length - 1].title}`, main: true, negative: data.end < 0, value: <span data-money=""><AnimatedNumber value={data.end} from={data.start} /></span> },
                { label: 'Today', value: <span data-money="">{money(data.start)}</span> },
                { label: 'Change', negative: data.end < data.start, value: <span data-money="">{money(data.end - data.start, { sign: true })}</span> },
                { label: `Lowest, ${data.lowest.title}`, negative: data.lowest.total < 0, value: <span data-money="">{money(data.lowest.total)}</span> },
              ]}
            />
            <div className={styles.chartLg}>
              <XYChart aria-label={`Projected balance from ${money(data.start)} to ${money(data.end)}, lowest ${money(data.lowest.total)} on ${data.lowest.title}. Use the arrow keys to inspect each point.`} labels={data.points.map((p) => p.label)} titles={data.points.map((p) => p.title)} series={series} />
            </div>
            {series.length > 1 && <Legend items={series} />}
          </>
        )}
      </Pane>
    </>
  )
}

// ---------------------------------------------------------------- sankey

type SankeyMeta = Partial<NonNullable<SankeyWidget['meta']>>
function useSankey(meta: SankeyMeta) {
  const [start, end] = useRange(meta.timeFrame ?? { start: months.currentMonth(), end: months.currentMonth(), mode: 'sliding-window' })
  const { data } = useReport('sankey', { start, end, mode: meta.mode, top: meta.topNcategories, conditions: meta.conditions, conditionsOp: meta.conditionsOp }, sankey)
  if (!data) return null
  return { data, nodes: data.nodes.map((n) => ({ ...n, color: n.hue == null ? 'var(--ink-3)' : n.column === 0 ? 'var(--group-income)' : groupColor(n.hue) })), label: `Money flow: ${money(data.income)} in, ${money(data.out)} out to ${data.nodes.filter((n) => n.column === 2).map((n) => n.name).join(', ')}.` }
}

export function SankeyCard({ widget }: { widget: SankeyWidget }) {
  const r = useSankey(widget.meta ?? {})
  if (!r) return <Skeleton />
  if (!r.data.flows.length) return <p className={styles.quiet}>No money moved in this range.</p>
  return <div className={styles.grow}><Sankey aria-label={r.label} nodes={r.nodes} flows={r.data.flows} bare={widget.width < 6} /></div>
}

export function SankeyScreen() {
  const { meta, update, state } = useWidgetMeta<SankeyWidget>('sankey-card')
  const r = useSankey(meta)
  const go = useGo()
  if (state === 'missing') return <Missing />
  const open = (id: string) => {
    const node = r?.data.nodes.find((n) => n.id === id)
    if (!node || node.hue == null || id.endsWith(':rest')) return
    go(drillFor(meta, [cond('account', 'onBudget', ''), cond(node.column === 2 ? 'category_group' : 'category', 'is', id), ...dateBetween(r!.data.start, r!.data.end)]))
  }
  return (
    <>
      <ReportHeader title={meta.name || 'Money flow'} onRename={(name) => update({ name })}>
        <RangeControl value={meta.timeFrame ?? { start: months.currentMonth(), end: months.currentMonth(), mode: 'sliding-window' }} onChange={(timeFrame) => update({ timeFrame })} />
        <Segmented aria-label="Show" items={[{ id: 'spent', label: 'Spent' }, { id: 'budgeted', label: 'Budgeted' }]} value={meta.mode ?? 'spent'} onChange={(mode) => update({ mode })} />
        <Select aria-label="Categories per group" items={[3, 5, 8, 12].map((n) => ({ id: n, label: `Top ${n} per group` }))} value={meta.topNcategories ?? 5} onChange={(topNcategories) => update({ topNcategories })} />
        <Filters conditions={meta.conditions} conditionsOp={meta.conditionsOp} onChange={update} />
      </ReportHeader>
      <Pane main className={styles.chartPane}>
        {!r ? <Skeleton /> : !r.data.flows.length ? <p className={styles.quiet}>No money moved in this range.</p> : (
          <>
            <Stats items={[{ label: 'In', main: true, value: <span data-money=""><AnimatedNumber value={r.data.income} /></span> }, { label: meta.mode === 'budgeted' ? 'Budgeted' : 'Spent', value: <span data-money="">{money(r.data.out)}</span> }, { label: 'Difference', negative: r.data.income < r.data.out, value: <span data-money="">{money(r.data.income - r.data.out, { sign: true })}</span> }]} />
            <div className={styles.chartXl}><Sankey aria-label={r.label} nodes={r.nodes} flows={r.data.flows} onSelect={open} /></div>
          </>
        )}
      </Pane>
    </>
  )
}

// ---------------------------------------------------------------- crossover point

type CrossoverMeta = Partial<NonNullable<CrossoverWidget['meta']>>
function useCrossover(meta: CrossoverMeta) {
  const [start, end] = useRange(meta.timeFrame)
  const { data: accounts } = useAccounts()
  const { data: categories } = useCategories()
  // defaults: every expense category against the off budget (investment) accounts
  const expenseCategoryIds = meta.expenseCategoryIds ?? categories?.list.filter((c) => !c.is_income && (meta.showHiddenCategories || !c.hidden)).map((c) => c.id) ?? []
  const incomeAccountIds = meta.incomeAccountIds ?? accounts?.filter((a) => a.offbudget && !a.closed).map((a) => a.id) ?? []
  const { data } = useReport(
    'crossover',
    { start, end, expenseCategoryIds, incomeAccountIds, safeWithdrawalRate: meta.safeWithdrawalRate, estimatedReturn: meta.estimatedReturn, expectedContribution: meta.expectedContribution, projectionType: meta.projectionType, expenseAdjustmentFactor: meta.expenseAdjustmentFactor },
    crossover,
    !!accounts && !!categories,
  )
  const series: Series[] = data
    ? [
        { name: 'Investment income', color: 'var(--group-income)', type: 'area', values: data.points.map((p) => p.income) },
        { name: 'Expenses', color: 'var(--group-7)', values: data.points.map((p, i) => (i < data.historyLength ? p.expenses : null)) },
        { name: 'Expected expenses', color: 'var(--group-7)', dashed: true, values: data.points.map((p, i) => (i >= data.historyLength - 1 ? p.expenses : null)) },
      ]
    : []
  const verdict = !data ? '' : data.crossover ? `Crossover in ${data.crossover.title}, about ${data.yearsToGo!.toLocaleString(undefined, { maximumFractionDigits: 1 })} years from now` : 'No crossover within fifty years at this rate'
  return { data, series, verdict, expenseCategoryIds, incomeAccountIds }
}

export function CrossoverCard({ widget, tall }: { widget: CrossoverWidget; tall: boolean }) {
  const { data, series, verdict } = useCrossover(widget.meta ?? {})
  if (!data) return <Skeleton />
  if (!data.points.length) return <p className={styles.quiet}>Pick the investment accounts to project in the full report.</p>
  return (
    <>
      <span className={styles.figure}>{data.yearsToGo == null ? 'Not yet' : `${data.yearsToGo.toLocaleString(undefined, { maximumFractionDigits: 1 })} years`}</span>
      <span className={styles.delta}>{verdict}</span>
      <div className={styles.grow}><XYChart aria-label={`${verdict}. Use the arrow keys to inspect each month.`} labels={data.points.map((p) => p.label)} titles={data.points.map((p) => p.title)} series={series} bare={!tall} /></div>
    </>
  )
}

export function CrossoverScreen() {
  const { meta, update, state } = useWidgetMeta<CrossoverWidget>('crossover-card')
  const { data, series, verdict, expenseCategoryIds, incomeAccountIds } = useCrossover(meta)
  const { data: accounts = [] } = useAccounts()
  const { data: categories } = useCategories()
  if (state === 'missing') return <Missing />
  return (
    <>
      <ReportHeader title={meta.name || 'Crossover point'} onRename={(name) => update({ name })}>
        <RangeControl value={meta.timeFrame} onChange={(timeFrame) => update({ timeFrame })} />
        <Checklist label={`${incomeAccountIds.length} investment accounts`} groups={[{ items: accounts.filter((a) => !a.closed).map((a) => ({ id: a.id, label: a.name })) }]} value={incomeAccountIds} onChange={(ids) => update({ incomeAccountIds: ids })} />
        <Checklist
          label={`${expenseCategoryIds.length} expense categories`}
          groups={(categories?.grouped ?? []).filter((g) => !g.is_income).map((g) => ({ title: g.name, items: (g.categories ?? []).map((c) => ({ id: c.id, label: c.name })) }))}
          value={expenseCategoryIds}
          onChange={(ids) => update({ expenseCategoryIds: ids })}
        />
      </ReportHeader>
      <Pane main className={styles.chartPane}>
        {!data ? <Skeleton /> : (
          <>
            <div className={styles.row}>
              <div>
                <h2 className={styles.h2}>{data.crossover ? 'You cross over in' : 'Not there yet'}</h2>
                <span className={styles.figureLg}>{data.crossover ? data.crossover.title : 'More than 50 years'}</span>
              </div>
              <span className={styles.delta} data-tone={data.crossover ? 'good' : 'bad'}>{verdict}</span>
            </div>
            <Stats
              items={[
                { label: 'Invested now', value: <span data-money="">{money(data.nestEgg)}</span> },
                { label: 'Needed', value: <span data-money="">{data.targetNestEgg == null ? 'unknown' : money(data.targetNestEgg)}</span> },
                { label: 'Expected monthly expenses', value: <span data-money="">{money(data.monthlyExpenses)}</span> },
                { label: 'Return seen in history', value: `${(data.historicalReturn * 100).toLocaleString(undefined, { maximumFractionDigits: 1 })}% a year` },
              ]}
            />
            <div className={styles.chartLg}><XYChart aria-label={`${verdict}. Use the arrow keys to inspect each month.`} labels={data.points.map((p) => p.label)} titles={data.points.map((p) => p.title)} series={series} /></div>
            <Legend items={series} />
          </>
        )}
      </Pane>
      <Pane padded>
        <h2 className={styles.h2}>Assumptions</h2>
        <p className={styles.sub}>The crossover point is when a safe withdrawal from your investments pays for your expenses.</p>
        <div className={styles.controls} style={{ alignItems: 'flex-end' }}>
          <Percent label="Safe withdrawal rate, % a year" value={meta.safeWithdrawalRate ?? 0.04} onChange={(v) => update({ safeWithdrawalRate: v ?? 0.04 })} />
          <Percent label="Expected return, % a year" optional value={meta.estimatedReturn} onChange={(estimatedReturn) => update({ estimatedReturn })} />
          <label className={styles.labelled}>
            <span>Monthly contribution</span>
            <span className={styles.amount}><AmountInput aria-label="Monthly contribution" value={meta.expectedContribution ?? 0} onCommit={(c) => update({ expectedContribution: c })} /></span>
          </label>
          <Select label="Expected expenses from" items={[{ id: 'hampel', label: 'Median, outliers removed' }, { id: 'median', label: 'Median' }, { id: 'mean', label: 'Average' }]} value={meta.projectionType ?? 'hampel'} onChange={(projectionType) => update({ projectionType })} />
          <Percent label="Expenses in retirement, % of now" value={meta.expenseAdjustmentFactor ?? 1} onChange={(v) => update({ expenseAdjustmentFactor: v ?? 1 })} />
        </div>
      </Pane>
    </>
  )
}

// ---------------------------------------------------------------- age of money

type AgeMeta = Partial<NonNullable<AgeOfMoneyWidget['meta']>>
function useAge(meta: AgeMeta) {
  const { data: prefs } = usePrefs()
  const [start, end] = useRange(meta.timeFrame)
  return useReport('age-of-money', { start, end, granularity: meta.granularity, firstDow: prefs?.firstDayOfWeekIdx, conditions: meta.conditions, conditionsOp: meta.conditionsOp }, ageOfMoney).data
}
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`
const trendText = { up: 'Getting older: you are spending money you have had for longer', down: 'Getting younger: money is being spent sooner after it arrives', stable: 'Holding steady' }

export function AgeOfMoneyCard({ widget, tall }: { widget: AgeOfMoneyWidget; tall: boolean }) {
  const data = useAge(widget.meta ?? {})
  if (!data) return <Skeleton />
  if (data.age == null) return <p className={styles.quiet}>Not enough income and spending in this range to work out an age.</p>
  return (
    <>
      <span className={styles.figure}>{days(data.age)}</span>
      <span className={styles.delta} data-tone={data.trend === 'down' ? 'bad' : data.trend === 'up' ? 'good' : undefined}>{trendText[data.trend as keyof typeof trendText].split(':')[0]}</span>
      <div className={styles.grow}><XYChart aria-label={`Age of money is ${days(data.age)}. Use the arrow keys to inspect each period.`} labels={data.points.map((p) => p.label)} titles={data.points.map((p) => p.title)} format={days} tickFormat={String} series={[{ name: 'Age of money', color: 'var(--accent)', type: 'area', values: data.points.map((p) => p.age) }]} bare={!tall} /></div>
    </>
  )
}

export function AgeOfMoneyScreen() {
  const { meta, update, state } = useWidgetMeta<AgeOfMoneyWidget>('age-of-money-card')
  const data = useAge(meta)
  if (state === 'missing') return <Missing />
  return (
    <>
      <ReportHeader title={meta.name || 'Age of money'} onRename={(name) => update({ name })}>
        <RangeControl value={meta.timeFrame} onChange={(timeFrame) => update({ timeFrame })} />
        <Segmented aria-label="Detail" items={[{ id: 'daily', label: 'Daily' }, { id: 'weekly', label: 'Weekly' }, { id: 'monthly', label: 'Monthly' }]} value={meta.granularity ?? 'monthly'} onChange={(granularity) => update({ granularity })} />
        <Filters conditions={meta.conditions} conditionsOp={meta.conditionsOp} onChange={update} />
      </ReportHeader>
      <Pane main className={styles.chartPane}>
        {!data ? <Skeleton /> : data.age == null ? <p className={styles.quiet}>Not enough income and spending in this range to work out an age.</p> : (
          <>
            <div className={styles.row}>
              <div>
                <h2 className={styles.h2}>Your money is</h2>
                <span className={styles.figureLg}>{days(data.age)} old</span>
              </div>
              <span className={styles.delta} data-tone={data.trend === 'down' ? 'bad' : data.trend === 'up' ? 'good' : undefined}>{trendText[data.trend as keyof typeof trendText]}</span>
            </div>
            <div className={styles.chartLg}><XYChart aria-label={`Age of money is ${days(data.age)}. Use the arrow keys to inspect each period.`} labels={data.points.map((p) => p.label)} titles={data.points.map((p) => p.title)} format={days} tickFormat={String} series={[{ name: 'Age of money', color: 'var(--accent)', type: 'area', values: data.points.map((p) => p.age) }]} /></div>
            <p className={styles.sub}>The average number of days between money arriving and being spent, over your last ten expenses. Older is calmer: you are living on last month's income, not this week's.{data.short ? ' Some spending had no earlier income to draw on, so early figures are rough.' : ''}</p>
          </>
        )}
      </Pane>
    </>
  )
}
