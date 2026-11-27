import type { SpendingWidget } from '@actual-app/core/types/models'
import { usePrefs } from '../../data'
import { money, monthName, monthYear, months } from '../../format'
import { AnimatedNumber, Meter, MonthPicker, Pane, Select, Skeleton, Switch, groupColor, useGo } from '../../ui'
import { Legend, XYChart } from './charts'
import type { Series } from './charts'
import { customReport, defaultReport, drill, drillFor, dateBetween, spending, useEarliest, useReport, useWidgetMeta } from './data'
import { Filters, Missing, ReportHeader, Segmented } from './parts'
import styles from './parts.module.css'

type Meta = Partial<NonNullable<SpendingWidget['meta']>>
const modes = [
  { id: 'single-month', label: 'Another month' },
  { id: 'average', label: 'Average' },
  { id: 'budget', label: 'Budget' },
] as const
const averages = [
  { id: '3', label: 'Last 3 months' },
  { id: '6', label: 'Last 6 months' },
  { id: '12', label: 'Last 12 months' },
  { id: 'year-to-date', label: 'Year to date' },
  { id: 'all-time', label: 'All time' },
]

/** Which months a spending widget compares. A live widget always follows the current month. */
function resolve(meta: Meta) {
  const cur = months.currentMonth()
  const live = meta.isLive ?? true
  const gap = meta.compare && meta.compareTo ? Math.max(1, months.differenceInCalendarMonths(meta.compare, meta.compareTo)) : 1
  const compare = live ? cur : (meta.compare ?? cur)
  return { live, compare, compareTo: live ? months.subMonths(cur, gap) : (meta.compareTo ?? months.subMonths(compare, 1)), mode: meta.mode ?? 'single-month' }
}

function useSpending(meta: Meta) {
  const { compare, compareTo, mode } = resolve(meta)
  const { data: earliest } = useEarliest()
  const { data: prefs } = usePrefs()
  const { data } = useReport('spending', { compare, compareTo, averageRange: meta.averageRange, earliest, budgetType: prefs?.budgetType, conditions: meta.conditions, conditionsOp: meta.conditionsOp }, spending)
  if (!data) return null
  // the point "today" sits at: day of month for the current month, month end for a past one
  const at = compare === months.currentMonth() ? Math.min(28, months.getDay(months.currentDay())) - 1 : 27
  const ref = mode === 'average' ? { name: `Average of ${data.averageMonths.length} months`, values: data.average } : mode === 'budget' ? { name: 'Budgeted', values: data.budget } : { name: monthYear(compareTo), values: data.compareTo }
  const spent = data.compare[at] ?? 0
  const against = ref.values[at] ?? 0
  const series: Series[] = [
    { name: monthYear(compare), color: 'var(--accent)', type: 'area', values: data.compare },
    { name: ref.name, color: 'var(--ink-3)', dashed: true, values: ref.values },
  ]
  const verdict = `${money(Math.abs(spent - against))} ${spent > against ? 'more' : 'less'} than ${mode === 'budget' ? 'budgeted' : mode === 'average' ? 'average' : monthName(compareTo)} by this day`
  return { data, series, spent, against, verdict, compare, compareTo, mode }
}

const describe = (s: NonNullable<ReturnType<typeof useSpending>>) => `Spending in ${monthYear(s.compare)}: ${money(s.spent)}, ${s.verdict}. Use the arrow keys to inspect each day.`

export function SpendingCard({ widget, tall }: { widget: SpendingWidget; tall: boolean }) {
  const s = useSpending(widget.meta ?? {})
  if (!s) return <Skeleton />
  return (
    <>
      <AnimatedNumber className={styles.figure} value={s.spent} />
      <span data-money="" className={styles.delta} data-tone={s.spent > s.against ? 'bad' : 'good'}>{s.verdict}</span>
      <div className={styles.grow}>
        <XYChart aria-label={describe(s)} labels={s.data.labels} titles={s.data.labels.map((l) => `Day ${l}`)} series={s.series} bare={!tall} />
      </div>
    </>
  )
}

export function SpendingScreen() {
  const { meta, update, state } = useWidgetMeta<SpendingWidget>('spending-card')
  const s = useSpending(meta)
  const { live, compare, compareTo, mode } = resolve(meta)
  const go = useGo()
  const range = dateBetween(months.firstDayOfMonth(compare), months.lastDayOfMonth(compare))
  const { data: where } = useReport(
    'spending-where',
    { ...defaultReport(), isDateStatic: true, startDate: range[0].value as string, endDate: range[1].value as string, balanceType: 'Net Payment', conditions: meta.conditions ?? [], conditionsOp: meta.conditionsOp ?? 'and' },
    (r) => customReport(r),
  )
  if (state === 'missing') return <Missing />
  const avg = meta.averageRange?.mode === 'last-n-months' ? String(meta.averageRange.months) : (meta.averageRange?.mode ?? '3')
  const top = where?.groups.slice(0, 8) ?? []
  return (
    <>
      <ReportHeader title={meta.name || 'Spending'} onRename={(name) => update({ name })}>
        <span className={styles.inlineLabel}>Compare with</span>
        <Segmented aria-label="Compare with" items={modes} value={mode} onChange={(m) => update({ mode: m })} />
        <Switch isSelected={live} onChange={(isLive) => update({ isLive, compare, compareTo })}>Follow this month</Switch>
        {!live && <MonthPicker aria-label="Month" value={compare} max={months.currentMonth()} onChange={(m) => update({ compare: m, compareTo: compareTo >= m ? months.subMonths(m, 1) : compareTo })} />}
        {!live && mode === 'single-month' && <><span className={styles.to}>against</span><MonthPicker aria-label="Compared with" value={compareTo} max={months.prevMonth(compare)} onChange={(m) => update({ compare, compareTo: m })} /></>}
        {mode === 'average' && (
          <Select
            aria-label="Average of"
            items={averages}
            value={avg}
            onChange={(id) => update({ averageRange: id === 'year-to-date' || id === 'all-time' ? { mode: id } : { mode: 'last-n-months', months: Number(id) as 3 | 6 | 12 } })}
          />
        )}
        <Filters conditions={meta.conditions} conditionsOp={meta.conditionsOp} onChange={update} />
      </ReportHeader>
      <Pane main className={styles.chartPane}>
        {!s ? <Skeleton /> : (
          <>
            <div className={styles.row}>
              <div>
                <h2 className={styles.h2}>Spent in {monthName(s.compare)}</h2>
                <AnimatedNumber className={styles.figureLg} value={s.spent} />
              </div>
              <span data-money="" className={styles.delta} data-tone={s.spent > s.against ? 'bad' : 'good'}>{s.verdict}</span>
            </div>
            <div className={styles.chartLg}>
              <XYChart aria-label={describe(s)} labels={s.data.labels} titles={s.data.labels.map((l) => `Day ${l}`)} series={s.series} onSelect={() => go(drillFor(meta, [...range]))} />
            </div>
            <Legend items={s.series} />
          </>
        )}
      </Pane>
      <Pane padded>
        <h2 className={styles.h2}>Where it went</h2>
        <p className={styles.sub}>Top categories in {monthYear(compare)}. Pick one to see its transactions.</p>
        <ul className={styles.barList} data-columns>
          {top.map((g, i) => (
            <li key={g.id}>
              <button type="button" onClick={() => go(drill([...g.filter, ...range]))}>
                <span>{g.name}</span>
                <em data-money="">{money(Math.abs(g.total))}</em>
                <Meter value={g.total / (top[0].total || 1)} color={groupColor(i)} />
              </button>
            </li>
          ))}
        </ul>
        {where && !top.length && <p className={styles.quiet}>Nothing spent in {monthYear(compare)} yet.</p>}
      </Pane>
    </>
  )
}
