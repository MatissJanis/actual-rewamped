import { useState } from 'react'
import { useParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { q } from '@actual-app/core/shared/query'
import { extractTagsFromText } from '@actual-app/core/shared/tags'
import type { Query } from '@actual-app/core/shared/query'
import type { CustomReportEntity, FormulaWidget, DashboardPageEntity, DashboardWidgetEntity, RuleConditionEntity, SpendingAverageRange, SummaryContent, TimeFrame } from '@actual-app/core/types/models'
import type { Handlers } from '@actual-app/core/types/handlers'
import { mutate } from '../../data'
import { send } from '../../engine'
import { date as formatDay, monthYear, months, dateShort } from '../../format'

// Report numbers, computed the way the official client's report spreadsheets do
// (packages/desktop-client/src/components/reports/spreadsheets), as plain async functions over AQL.

export type Conditions = RuleConditionEntity[]
export type Filtered = { conditions?: Conditions; conditionsOp?: 'and' | 'or' }

export const run = async <T>(query: Query) => (await send('query', query.serialize())).data as T
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const earlier = (a: string, b: string) => (a < b ? a : b)

/** Rule conditions to an AQL filter object. */
export async function where({ conditions = [], conditionsOp }: Filtered) {
  const { filters } = await send('make-filters-from-conditions', { conditions: conditions.filter((c) => !c.customName) })
  return { [conditionsOp === 'or' ? '$or' : '$and']: filters }
}
export const between = (start: string, end: string) => ({ $and: [{ date: { $gte: start } }, { date: { $lte: end } }] })

/** Link to the transactions behind a figure (the accounts feature owns the route). */
export const drill = (conditions: Conditions, op?: 'and' | 'or') => `/accounts?filters=${encodeURIComponent(JSON.stringify(conditions))}${op === 'or' ? '&op=or' : ''}`
/** One rule condition. The engine's union type is stricter than what rules actually hold (a null category, say). */
export const cond = (field: string, op: string, value: unknown) => ({ field, op, value }) as unknown as RuleConditionEntity
/**
 * Link from a figure of a filtered report: the report's own conditions plus whatever narrows it to the figure
 * (dates, a category). The accounts route takes one flat list with one operator, so "match any" (`&op=or`) is
 * only sent when nothing narrows the link; otherwise the extras would become alternatives and show far too much.
 */
export const drillFor = (f: Filtered, extra: Conditions = []) => drill([...(f.conditions ?? []), ...extra], extra.length ? 'and' : f.conditionsOp)
export const dateBetween = (start: string, end: string): Conditions => [cond('date', 'gte', start), cond('date', 'lte', end)]

// ---------------------------------------------------------------- dashboard, saved reports

export type Widget = DashboardWidgetEntity
export type WidgetPatch = Parameters<Handlers['dashboard-update-widget']>[0]
export type NewWidget = Parameters<Handlers['dashboard-add-widget']>[0]
export const usePages = () => useQuery({ queryKey: ['dashboard-pages'], queryFn: () => run<DashboardPageEntity[]>(q('dashboard_pages').select('*')) })
export const useWidgets = (pageId: string | undefined) =>
  useQuery({ queryKey: ['dashboard', pageId], enabled: !!pageId, queryFn: () => run<Widget[]>(q('dashboard').filter({ dashboard_page_id: pageId }).select('*')) })
export const useWidget = (id: string | undefined) =>
  useQuery({ queryKey: ['dashboard-widget', id], enabled: !!id, queryFn: async () => (await run<Widget[]>(q('dashboard').filter({ id }).select('*')))[0] ?? null })
/** Dashboard cards (on any page) that show a saved report. */
export const reportWidgets = async (reportId: string) => (await run<Widget[]>(q('dashboard').filter({ type: 'custom-report' }).select('*'))).filter((w) => w.type === 'custom-report' && w.meta.id === reportId)
export const useSavedReports = () => useQuery({ queryKey: ['custom-reports'], queryFn: () => send('report/get') })
/** Month of the first transaction in the budget (`'YYYY-MM'`), for "All time". */
export const useEarliest = () =>
  useQuery({ queryKey: ['earliest-transaction'], queryFn: async () => months.monthFromDate((await send('get-earliest-transaction'))?.date ?? months.currentDay()) })

// ---------------------------------------------------------------- time

/** A widget's time frame to concrete bounds (months, or days for day-shaped sliding windows). Ported from Actual's `calculateTimeRange`. */
export function resolveRange(tf: Partial<TimeFrame> | undefined, earliest?: string): [string, string] {
  const cur = months.currentMonth()
  const start = tf?.start ?? months.subMonths(cur, 5)
  const end = tf?.end ?? cur
  switch (tf?.mode ?? 'sliding-window') {
    case 'full':
      return [earliest ?? start, cur]
    case 'sliding-window': {
      if (months.isValidYearMonthDay(start) && months.isValidYearMonthDay(end)) {
        const today = months.currentDay()
        return [months.subDays(today, Math.max(0, months.differenceInCalendarDays(end, start))), today]
      }
      const offset = months.differenceInCalendarMonths(end, start)
      return start > end ? [cur, months.subMonths(cur, -offset)] : [months.subMonths(cur, offset), cur]
    }
    case 'lastMonth':
      return [months.subMonths(cur, 1), months.subMonths(cur, 1)]
    case 'lastYear':
      return [months.getYearStart(months.prevYear(cur)), months.getYearEnd(months.prevYear(cur))]
    case 'yearToDate':
      return [`${months.currentYear()}-01`, cur]
    case 'priorYearToDate':
      return [months.getYearStart(months.prevYear(cur)), months.prevYear(months.currentDay(), 'yyyy-MM-dd')]
    case 'currentQuarter':
      return [months.getQuarterStart(cur), months.getQuarterEnd(cur)]
    case 'previousQuarter':
      return [months.getQuarterStart(months.prevQuarter(cur)), months.getQuarterEnd(months.prevQuarter(cur))]
    default:
      return [start, end]
  }
}

export type Bucket = { key: string; /** Short axis label. */ label: string; /** Long name. */ title: string; start: string; end: string }

/** The intervals of a report between two days. */
export function buckets(interval: string, start: string, end: string, firstDow?: string): Bucket[] {
  const fdow = firstDow as Parameters<typeof months.weekFromDate>[1]
  if (interval === 'Daily') return months.dayRangeInclusive(start, end).map((d) => ({ key: d, label: dateShort(d), title: formatDay(d), start: d, end: d }))
  if (interval === 'Weekly')
    return months.weekRangeInclusive(start, end, fdow).map((w) => ({ key: w, label: dateShort(w), title: `Week of ${formatDay(w)}`, start: w, end: months.getWeekEnd(w, fdow) }))
  if (interval === 'Quarterly') {
    const quarters = [...new Set(months.rangeInclusive(months.getMonth(start), months.getMonth(end)).map(quarterOf))]
    return quarters.map((key) => {
      const [y, n] = key.split('-Q').map(Number)
      const first = `${y}-${String(n * 3 - 2).padStart(2, '0')}`
      return { key, label: `Q${n} ${String(y).slice(2)}`, title: `Q${n} ${y}`, start: months.firstDayOfMonth(first), end: months.lastDayOfMonth(months.addMonths(first, 2)) }
    })
  }
  if (interval === 'Yearly') return months.yearRangeInclusive(start, end).map((y) => ({ key: y, label: y, title: y, start: `${y}-01-01`, end: `${y}-12-31` }))
  const list = months.rangeInclusive(months.getMonth(start), months.getMonth(end))
  return list.map((m) => ({ key: m, label: months.format(m, list.length > 12 ? 'MMM yy' : 'MMM'), title: monthYear(m), start: months.firstDayOfMonth(m), end: months.lastDayOfMonth(m) }))
}
const quarterOf = (day: string) => `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`
const bucketKey = (interval: string, day: string, firstDow?: string) =>
  interval === 'Quarterly' ? quarterOf(day) : interval === 'Daily' ? day : interval === 'Weekly' ? months.weekFromDate(day, firstDow as Parameters<typeof months.weekFromDate>[1]) : interval === 'Yearly' ? day.slice(0, 4) : day.slice(0, 7)

// ---------------------------------------------------------------- net worth

type RangeArgs = Filtered & { /** `'YYYY-MM'` or a day. */ start: string; end: string }

export async function netWorth({ start, end, interval = 'Monthly', firstDow, ...f }: RangeArgs & { interval?: string; firstDow?: string }) {
  const startDay = months.firstDayOfMonth(start)
  let endDay = months.lastDayOfMonth(end)
  if (interval === 'Daily' || interval === 'Weekly') endDay = earlier(endDay, months.currentDay())
  // ponytail: one query for every day and account up to the end, swept in JS. Actual runs two queries per account.
  const [rows, accounts] = await Promise.all([
    run<{ date: string; account: string; amount: number }[]>(
      q('transactions').filter(await where(f)).filter({ date: { $lte: endDay } }).groupBy(['date', 'account']).select(['date', 'account', { amount: { $sum: '$amount' } }]),
    ),
    send('accounts-get'),
  ])
  rows.sort((a, b) => (a.date < b.date ? -1 : 1))
  const balance = new Map<string, number>()
  let at = 0
  const sweep = (until: string) => {
    for (; at < rows.length && rows[at].date <= until; at++) balance.set(rows[at].account, (balance.get(rows[at].account) ?? 0) + rows[at].amount)
    const all = [...balance.values()]
    return { assets: sum(all.filter((v) => v > 0)), debt: sum(all.filter((v) => v < 0)), net: sum(all), byAccount: Object.fromEntries(balance) as Record<string, number> }
  }
  let before = sweep(months.subDays(startDay, 1)).net
  const points = buckets(interval, startDay, endDay, firstDow).map((b) => {
    const p = { ...b, ...sweep(b.end), change: 0 }
    p.change = p.net - before
    before = p.net
    return p
  })
  return { points, accounts: accounts.map((a, hue) => ({ id: a.id, name: a.name, hue, balance: balance.get(a.id) ?? 0 })).filter((a) => a.balance !== 0 || points.some((p) => p.byAccount[a.id])) }
}

// ---------------------------------------------------------------- cash flow

export async function cashFlow({ start, end, ...f }: RangeArgs) {
  const s = months.firstDayOfMonth(start)
  const e = earlier(months.lastDayOfMonth(end), months.currentDay())
  // long ranges are shown by month, short ones by day
  const concise = months.differenceInCalendarDays(months.lastDayOfMonth(end), s) > 31 * 3
  const w = await where(f)
  type Row = { date: string; isTransfer: string | null; amount: number }
  const flows = (sign: object) => {
    const base = q('transactions').filter(w).filter({ ...between(s, months.lastDayOfMonth(e)), 'account.offbudget': false }).filter({ amount: sign })
    return run<Row[]>(
      concise
        ? base.groupBy([{ $month: '$date' }, 'payee.transfer_acct']).select([{ date: { $month: '$date' } }, { isTransfer: 'payee.transfer_acct' }, { amount: { $sum: '$amount' } }])
        : base.groupBy(['date', 'payee.transfer_acct']).select(['date', { isTransfer: 'payee.transfer_acct' }, { amount: { $sum: '$amount' } }]),
    )
  }
  const [starting, income, expense] = await Promise.all([
    run<number | null>(q('transactions').filter(w).filter({ date: { $lt: s }, 'account.offbudget': false }).calculate({ $sum: '$amount' })),
    flows({ $gt: 0 }),
    flows({ $lt: 0 }),
  ])
  const index = (rows: Row[]) => {
    const m = new Map<string, { own: number; transfer: number }>()
    for (const r of rows) {
      const c = m.get(r.date) ?? { own: 0, transfer: 0 }
      c[r.isTransfer == null ? 'own' : 'transfer'] += r.amount
      m.set(r.date, c)
    }
    return m
  }
  const [inc, exp] = [index(income), index(expense)]
  let balance = starting ?? 0
  const points = buckets(concise ? 'Monthly' : 'Daily', s, e).map((b) => {
    const i = inc.get(b.key)
    const x = exp.get(b.key)
    const transfers = (i?.transfer ?? 0) + (x?.transfer ?? 0)
    balance += (i?.own ?? 0) + (x?.own ?? 0) + transfers
    return { ...b, end: earlier(b.end, e), income: i?.own ?? 0, expense: x?.own ?? 0, transfers, balance }
  })
  const totals = { income: sum(points.map((p) => p.income)), expense: sum(points.map((p) => p.expense)), transfers: sum(points.map((p) => p.transfers)) }
  return { points, concise, ...totals, starting: starting ?? 0, balance, start: s, end: e }
}

// ---------------------------------------------------------------- spending

export const averageMonths = (range: SpendingAverageRange | undefined, compare: string, earliest?: string) => {
  const last = months.prevMonth(compare)
  const first =
    range?.mode === 'all-time' ? (earliest ?? last) : range?.mode === 'year-to-date' ? `${months.getYear(compare)}-01` : months.subMonths(compare, range?.mode === 'last-n-months' ? range.months : 3)
  return first > last ? [] : months.rangeInclusive(first, last)
}

/** Cumulative spending by day of month (28 points; the last one is "28th to month end"), as positive cents. */
export async function spending({ compare, compareTo, averageRange, earliest, budgetType, ...f }: Filtered & { compare: string; compareTo: string; averageRange?: SpendingAverageRange; earliest?: string; budgetType?: string }) {
  const avg = averageMonths(averageRange, compare, earliest)
  const all = [compare, compareTo, ...avg].sort()
  const today = months.currentDay()
  const [rows, categories] = await Promise.all([
    run<{ date: string; income: boolean | number | null; amount: number }[]>(
      q('transactions')
        .filter(await where(f))
        .filter({ ...between(months.firstDayOfMonth(all[0]), months.lastDayOfMonth(all[all.length - 1])), 'account.offbudget': false })
        .groupBy(['date', 'category.is_income'])
        .select(['date', { income: 'category.is_income' }, { amount: { $sum: '$amount' } }]),
    ),
    send('get-categories'),
  ])
  const byDay = new Map<string, number>()
  for (const r of rows) if (!r.income) byDay.set(r.date, (byDay.get(r.date) ?? 0) + r.amount)
  const budget = (await run<number | null>(
    q(budgetType === 'tracking' ? 'reflect_budgets' : 'zero_budgets')
      .filter({ $and: [{ month: { $eq: parseInt(compare.replace('-', ''), 10) } }, { category: { $oneof: categories.list.filter((c) => !c.is_income).map((c) => c.id) } }] })
      .calculate({ $sum: '$amount' }),
  )) ?? 0

  const cumulative = (month: string) => {
    let total = 0
    const out: (number | null)[] = []
    for (const day of months.dayRangeInclusive(months.firstDayOfMonth(month), months.lastDayOfMonth(month))) {
      if (day <= today) total -= byDay.get(day) ?? 0
      const n = Number(day.slice(8))
      if (n <= 28) out.push(day <= today ? total : null)
      else if (out[27] != null) out[27] = total
    }
    return out
  }
  const averaged = avg.map(cumulative)
  const days = months.dayRangeInclusive(months.firstDayOfMonth(compare), months.lastDayOfMonth(compare)).length
  const idx = Array.from({ length: 28 }, (_, i) => i)
  return {
    labels: idx.map((i) => (i === 27 ? '28+' : String(i + 1))),
    compare: cumulative(compare),
    compareTo: cumulative(compareTo),
    average: idx.map((i) => (averaged.length ? Math.round(sum(averaged.map((m) => m[i] ?? 0)) / averaged.length) : null)),
    budget: idx.map((i) => (i === 27 ? budget : Math.round((budget * (i + 1)) / days))),
    averageMonths: avg,
  }
}

// ---------------------------------------------------------------- summary

export async function summary({ start, end, content, ...f }: RangeArgs & { content: SummaryContent }) {
  const s = months.firstDayOfMonth(start)
  const e = months.getMonth(end) === months.currentMonth() ? months.currentDay() : months.lastDayOfMonth(end)
  const rows = await run<{ date: string; amount: number | null; count: number }[]>(
    q('transactions').filter(between(s, e)).filter(await where(f)).groupBy(['date']).select(['date', { amount: { $sum: '$amount' } }, { count: { $count: '*' } }]),
  )
  const dividend = sum(rows.map((r) => r.amount ?? 0))
  const count = sum(rows.map((r) => r.count))
  let divisor = 0
  let total = dividend
  if (content.type === 'avgPerTransact') {
    divisor = count
    total = count ? dividend / count : 0
  } else if (content.type === 'avgPerMonth') {
    // the last month counts for the share of it that has passed
    divisor = months.differenceInCalendarMonths(e, s) + months.getDay(e) / months.getDay(months.lastDayOfMonth(e))
    total = rows.length ? dividend / divisor : 0
  } else if (content.type === 'avgPerYear') {
    divisor = (months.differenceInCalendarDays(e, s) + 1) / 365.25
    total = rows.length ? dividend / divisor : 0
  } else if (content.type === 'percentage') {
    let query = q('transactions').filter(await where({ conditions: content.divisorConditions, conditionsOp: content.divisorConditionsOp }))
    if (!content.divisorAllTimeDateRange) query = query.filter(between(s, e))
    divisor = (await run<number | null>(query.calculate({ $sum: '$amount' }))) ?? 0
    total = divisor ? Math.round((dividend / divisor) * 10000) / 100 : 0
  }
  const byMonth = new Map<string, number>()
  for (const r of rows) byMonth.set(r.date.slice(0, 7), (byMonth.get(r.date.slice(0, 7)) ?? 0) + (r.amount ?? 0))
  const monthly = months.rangeInclusive(months.getMonth(s), months.getMonth(e)).map((m) => ({ label: months.format(m, 'MMM'), title: monthYear(m), value: byMonth.get(m) ?? 0 }))
  return { total, dividend, divisor, count, monthly, start: s, end: e, percent: content.type === 'percentage' }
}

// ---------------------------------------------------------------- calendar

export async function calendar({ start, end, ...f }: RangeArgs) {
  const s = months.firstDayOfMonth(start)
  const e = months.lastDayOfMonth(end)
  const w = await where(f)
  const days = (sign: object) => run<{ date: string; amount: number }[]>(q('transactions').filter(between(s, e)).filter(w).filter({ amount: sign }).groupBy(['date']).select(['date', { amount: { $sum: '$amount' } }]))
  const [income, expense] = (await Promise.all([days({ $gt: 0 }), days({ $lt: 0 })])).map((rows) => new Map(rows.map((r) => [r.date, r.amount])))
  const list = months.rangeInclusive(months.getMonth(s), months.getMonth(e)).map((month) => {
    const cells = months.dayRangeInclusive(months.firstDayOfMonth(month), months.lastDayOfMonth(month)).map((day) => ({ day, income: income.get(day) ?? 0, expense: expense.get(day) ?? 0 }))
    return { month, days: cells, income: sum(cells.map((c) => c.income)), expense: sum(cells.map((c) => c.expense)) }
  })
  return { months: list, income: sum(list.map((m) => m.income)), expense: sum(list.map((m) => m.expense)), max: Math.max(1, ...list.flatMap((m) => m.days.flatMap((d) => [d.income, -d.expense]))) }
}

// ---------------------------------------------------------------- custom reports

export const reportOptions = {
  groupBy: ['Category', 'Group', 'CategoryGroup', 'Payee', 'Account', 'Tag', 'Interval'],
  interval: ['Daily', 'Weekly', 'Monthly', 'Quarterly', 'Yearly'],
  balanceType: ['Payment', 'Deposit', 'Net', 'Net Payment', 'Net Deposit', 'Budgeted'],
  dateRange: ['This week', 'Last week', 'This month', 'Last month', 'Last 3 months', 'Last 6 months', 'Last 12 months', 'Year to date', 'Last year', 'Prior year to date', 'All time'],
  sortBy: [
    { id: 'desc', label: 'Largest first' },
    { id: 'asc', label: 'Smallest first' },
    { id: 'name', label: 'Name' },
    { id: 'budget', label: 'Budget order' },
  ],
  /** Chart types Actual allows per mode, with our labels. */
  graphs: {
    total: [
      { id: 'TableGraph', label: 'Table' },
      { id: 'BarGraph', label: 'Bars' },
      { id: 'AreaGraph', label: 'Area' },
      { id: 'DonutGraph', label: 'Donut' },
    ],
    time: [
      { id: 'TableGraph', label: 'Table' },
      { id: 'StackedBarGraph', label: 'Stacked bars' },
      { id: 'LineGraph', label: 'Lines' },
    ],
  },
} as const

/** Same defaults as Actual's new custom report. */
export const defaultReport = (): CustomReportEntity => ({
  id: '',
  name: '',
  startDate: months.subMonths(months.currentMonth(), 5) + '-01',
  endDate: months.currentDay(),
  isDateStatic: false,
  dateRange: 'Last 6 months',
  mode: 'total',
  groupBy: 'Category',
  interval: 'Monthly',
  balanceType: 'Payment',
  sortBy: 'desc',
  showEmpty: false,
  showOffBudget: false,
  showHiddenCategories: true,
  includeCurrentInterval: true,
  showUncategorized: true,
  trimIntervals: false,
  showTrendLines: false,
  graphType: 'BarGraph',
  conditions: [],
  conditionsOp: 'and',
})

/** A report's live date range as two days. */
export function reportRange(r: CustomReportEntity, earliest?: string, firstDow?: string): [string, string] {
  if (r.isDateStatic) return [r.startDate, r.endDate]
  const fdow = firstDow as Parameters<typeof months.weekFromDate>[1]
  const today = months.currentDay()
  const cur = months.currentMonth()
  const prevYear = months.prevYear(cur).slice(0, 4)
  const lastN = /^Last (\d+) months$/.exec(r.dateRange)
  if (lastN) {
    const n = Number(lastN[1])
    return r.includeCurrentInterval ? [months.subMonths(cur, n - 1) + '-01', today] : [months.subMonths(cur, n) + '-01', months.lastDayOfMonth(months.prevMonth(cur))]
  }
  switch (r.dateRange) {
    case 'This week':
      return [months.currentWeek(fdow), months.getWeekEnd(months.currentWeek(fdow), fdow)]
    case 'Last week': {
      const w = months.subWeeks(months.currentWeek(fdow), 1)
      return [w, months.getWeekEnd(w, fdow)]
    }
    case 'This month':
      return [cur + '-01', months.lastDayOfMonth(cur)]
    case 'Last month':
      return [months.prevMonth(cur) + '-01', months.lastDayOfMonth(months.prevMonth(cur))]
    case 'Year to date':
      return [`${months.currentYear()}-01-01`, today]
    case 'Last year':
      return [`${prevYear}-01-01`, `${prevYear}-12-31`]
    case 'Prior year to date':
      return [`${prevYear}-01-01`, months.prevYear(today, 'yyyy-MM-dd')]
    case 'All time':
      return [(earliest ?? cur) + '-01', today]
    default:
      return [r.startDate, r.endDate]
  }
}

export type ReportGroup = {
  id: string
  name: string
  /** One value per bucket, signed as Actual stores it (payments are negative). */
  values: number[]
  total: number
  /** Conditions that select this group's transactions. */
  filter: Conditions
  /** Position among all entities of this kind, so a group keeps its colour whatever else is filtered out. */
  hue: number
  /** The category group, for the category+group split. */
  parent?: { id: string; name: string; hue: number }
}
export type ReportData = Awaited<ReturnType<typeof customReport>>

type ReportRow = {
  date: string; category: string | null; categoryHidden: unknown; categoryGroup: string | null; categoryGroupHidden: unknown
  account: string; accountOffBudget: unknown; payee: string | null; transferAccount: string | null; amount: number; notes?: string | null
}
const special = { off_budget: 'Off budget', transfer: 'Transfers', other: 'Uncategorized' } as const
const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

/** A custom report: totals per group and interval, the way Actual's custom report spreadsheet builds them. */
export async function customReport(report: CustomReportEntity, earliest?: string, firstDow?: string) {
  const [start, end] = reportRange(report, earliest, firstDow)
  const { groupBy, balanceType } = report
  const budgeted = balanceType === 'Budgeted'
  // budgets exist per month, so a budgeted report cannot be finer than monthly
  const interval = budgeted && (report.interval === 'Daily' || report.interval === 'Weekly') ? 'Monthly' : report.interval
  const transform = interval === 'Yearly' ? '$year' : interval === 'Monthly' || interval === 'Quarterly' ? '$month' : '$day'
  const w = await where(report)
  const byTag = groupBy === 'Tag'
  const side = (sign: object) =>
    run<ReportRow[]>(
      q('transactions')
        .filter(w)
        .filter(between(start, end))
        .filter({ amount: sign })
        .groupBy([{ [transform]: '$date' }, { $id: '$account' }, { $id: '$payee' }, { $id: '$category' }, { $id: '$payee.transfer_acct.id' }, ...(byTag ? ['notes'] : [])])
        .select([
          { date: { [transform]: '$date' } },
          { category: { $id: '$category.id' } },
          { categoryHidden: { $id: '$category.hidden' } },
          { categoryGroup: { $id: '$category.group.id' } },
          { categoryGroupHidden: { $id: '$category.group.hidden' } },
          { account: { $id: '$account.id' } },
          { accountOffBudget: { $id: '$account.offbudget' } },
          { payee: { $id: '$payee.id' } },
          { transferAccount: { $id: '$payee.transfer_acct.id' } },
          { amount: { $sum: '$amount' } },
          ...(byTag ? ['notes'] : []),
        ]),
    )
  /** Budgeted amounts as if they were transactions: one row per category and month. */
  const budgetRows = async (): Promise<ReportRow[]> => {
    const sheets = await Promise.all(months.rangeInclusive(months.getMonth(start), months.getMonth(end)).map((month) => send('api/budget-month', { month }).then((sheet) => ({ month, sheet }), () => null)))
    type Cat = { id: string; hidden?: boolean; budgeted?: number }
    type Group = { id: string; hidden?: boolean; is_income?: boolean; categories?: Cat[] }
    return sheets.flatMap((m) =>
      !m ? [] : (m.sheet.categoryGroups as Group[]).filter((g) => !g.is_income).flatMap((g) =>
        (g.categories ?? []).filter((c) => c.budgeted).map((c) => ({
          date: m.month, category: c.id, categoryHidden: c.hidden, categoryGroup: g.id, categoryGroupHidden: g.hidden,
          account: '', accountOffBudget: false, payee: null, transferAccount: null, amount: c.budgeted ?? 0,
        })),
      ),
    )
  }
  const [assets, debts, categories, payees, accounts] = await Promise.all([
    budgeted ? budgetRows() : side({ $gt: 0 }),
    budgeted ? [] : side({ $lt: 0 }),
    send('get-categories'),
    send('payees-get'),
    send('accounts-get'),
  ])

  const shown = (r: ReportRow) =>
    (report.showHiddenCategories || (!r.categoryHidden && !r.categoryGroupHidden)) && (report.showOffBudget || !r.accountOffBudget) && (report.showUncategorized || r.category != null || !!r.accountOffBudget)
  const uncategorized = (r: ReportRow) => (r.accountOffBudget ? 'off_budget' : r.transferAccount ? 'transfer' : 'other')
  const tagsOf = (r: ReportRow) => extractTagsFromText(r.notes ?? '').toSorted()
  const keyOf = (r: ReportRow): string =>
    groupBy === 'Interval' ? 'all'
    : byTag ? `tag:${tagsOf(r).join('+')}`
    : groupBy === 'Payee' ? (r.payee ?? 'other')
    : groupBy === 'Account' ? r.account
    : r.category && !r.accountOffBudget ? (groupBy === 'Group' ? (r.categoryGroup ?? 'other') : r.category)
    : uncategorized(r)

  // every entity in its natural (budget / sidebar) order, so "show empty", "budget order" and colours are stable
  const field = groupBy === 'Group' ? 'category_group' : groupBy === 'CategoryGroup' ? 'category' : groupBy.toLowerCase()
  const is = (value: string | null): Conditions => [cond(field, 'is', value)]
  type Entity = { id: string; name: string; filter: Conditions; parent?: { id: string; name: string; hue: number } }
  const tagSets = byTag ? [...new Map([...assets, ...debts].map((r) => [keyOf(r), tagsOf(r)])).values()] : []
  const entities: Entity[] =
    groupBy === 'Interval' ? [{ id: 'all', name: 'Total', filter: [] }]
    : byTag ? tagSets.toSorted((a, b) => a.join().localeCompare(b.join())).map((tags) => ({ id: `tag:${tags.join('+')}`, name: tags.length ? tags.map((t) => `#${t}`).join(' + ') : 'Untagged', filter: tags.map((t) => cond('notes', 'hasTags', `#${t}`)) }))
    : groupBy === 'Payee' ? [...payees.map((p) => ({ id: p.id, name: p.name, filter: is(p.id) })), { id: 'other', name: 'No payee', filter: is(null) }]
    : groupBy === 'Account' ? accounts.map((a) => ({ id: a.id, name: a.name, filter: is(a.id) }))
    : [
        ...(groupBy === 'Group'
          ? categories.grouped.map((g) => ({ id: g.id, name: g.name, filter: is(g.id) }))
          : categories.grouped.flatMap((g, gi) => (g.categories ?? []).map((c) => ({ id: c.id, name: c.name, filter: is(c.id), parent: { id: g.id, name: g.name, hue: gi } })))),
        ...(['other', 'transfer', 'off_budget'] as const).map((id) => ({ id, name: special[id], filter: [cond('category', 'is', null)], parent: { id: 'none', name: 'No group', hue: categories.grouped.length } })),
      ]

  let list = buckets(interval, start, end, firstDow)
  const at = new Map(list.map((b, i) => [b.key, i]))
  const cells = new Map<string, { a: number[]; d: number[] }>()
  const add = (rows: ReportRow[], side: 'a' | 'd') => {
    for (const r of rows.filter(shown)) {
      const i = at.get(bucketKey(interval, r.date.length === 4 ? `${r.date}-01-01` : r.date.length === 7 ? `${r.date}-01` : r.date, firstDow))
      if (i == null) continue
      const key = keyOf(r)
      const c = cells.get(key) ?? { a: list.map(() => 0), d: list.map(() => 0) }
      c[side][i] += r.amount
      cells.set(key, c)
    }
  }
  add(assets, 'a')
  add(debts, 'd')

  const value = (a: number, d: number) =>
    balanceType === 'Payment' ? d : balanceType === 'Deposit' ? a : balanceType === 'Net Payment' ? Math.min(0, a + d) : balanceType === 'Net Deposit' ? Math.max(0, a + d) : a + d
  const rank = new Map(entities.map((e, i) => [e.id, i]))
  const sign: Conditions = balanceType === 'Payment' ? [cond('amount', 'lt', 0)] : balanceType === 'Deposit' ? [cond('amount', 'gt', 0)] : []
  const common: Conditions = [...(report.conditions ?? []), ...sign, ...(report.showOffBudget ? [] : [cond('account', 'onBudget', '')])]
  let groups: (ReportGroup & { seen: boolean })[] = entities
    .map((e, i) => {
      const c = cells.get(e.id)
      const values = list.map((_, j) => value(c?.a[j] ?? 0, c?.d[j] ?? 0))
      return { ...e, values, total: value(sum(c?.a ?? []), sum(c?.d ?? [])), filter: [...common, ...e.filter], seen: !!c, hue: byTag ? hash(e.id) : i }
    })
    .filter((g) => (report.showEmpty && groupBy !== 'Payee') || g.total !== 0 || (g.seen && balanceType === 'Net'))
  const by = report.sortBy ?? 'desc'
  const size = (g: ReportGroup) => Math.abs(g.total)
  groups.sort((a, b) => (by === 'name' ? a.name.localeCompare(b.name) : by === 'budget' ? rank.get(a.id)! - rank.get(b.id)! : by === 'asc' ? size(a) - size(b) : size(b) - size(a)))

  if (report.trimIntervals) {
    // drop the empty intervals before the first and after the last one with anything in it
    const live = list.map((_, i) => groups.some((g) => g.values[i] !== 0))
    const [from, to] = [live.indexOf(true), live.lastIndexOf(true)]
    if (from >= 0) {
      list = list.slice(from, to + 1)
      groups = groups.map((g) => ({ ...g, values: g.values.slice(from, to + 1) }))
    }
  }

  const totals = list.map((_, i) => sum(groups.map((g) => g.values[i])))
  /** Multiply by this to draw: payments are stored negative but charted as positive sizes. */
  const flip = balanceType === 'Payment' || balanceType === 'Net Payment' ? -1 : 1
  return { buckets: list, groups: groups as ReportGroup[], totals, total: sum(groups.map((g) => g.total)), start, end, common, flip, op: report.conditionsOp }
}

/** A least-squares straight line through the values: the trend. */
export function trend(values: number[]): number[] {
  const n = values.length
  if (n < 2) return values
  const mx = (n - 1) / 2
  const my = sum(values) / n
  const slope = sum(values.map((v, i) => (i - mx) * (v - my))) / sum(values.map((_, i) => (i - mx) ** 2))
  return values.map((_, i) => Math.round(my + slope * (i - mx)))
}
if (import.meta.env.DEV) console.assert(trend([0, 10, 20]).join() === '0,10,20' && trend([5, 5, 5, 5]).join() === '5,5,5,5', 'trend')

// ---------------------------------------------------------------- budget sheets

export type BudgetCat = { id: string; name: string; hidden?: boolean; budgeted?: number; spent?: number; balance?: number; carryover?: boolean }
export type BudgetGroupSheet = { id: string; name: string; hidden?: boolean; is_income?: boolean; categories?: BudgetCat[] }
/** A month's expense groups with budgeted / spent / balance per category (empty for a month with no budget sheet). */
export const budgetGroups = async (month: string) =>
  send('api/budget-month', { month }).then((sheet) => (sheet.categoryGroups as BudgetGroupSheet[]).filter((g) => !g.is_income), () => [] as BudgetGroupSheet[])
/** Money that moves on to next month: what is left, or an overspend when the category rolls it over. */
export const carried = (cats: BudgetCat[]) => sum(cats.map((c) => ((c.balance ?? 0) > 0 || ((c.balance ?? 0) < 0 && c.carryover) ? (c.balance ?? 0) : 0)))

/** Which categories a report's category / group conditions pick (the other condition kinds do not apply to budget figures). */
export function categoryPicker({ conditions = [], conditionsOp }: Filtered) {
  const picks = conditions.filter((c) => !c.customName && (c.field === 'category' || c.field === 'category_group'))
  const test = (p: Conditions[number], id: string, group: string) => {
    const hit = ([] as unknown[]).concat(p.value).includes(p.field === 'category' ? id : group)
    return p.op === 'isNot' || p.op === 'notOneOf' ? !hit : hit
  }
  return (id: string, group: string) => !picks.length || (conditionsOp === 'or' ? picks.some((p) => test(p, id, group)) : picks.every((p) => test(p, id, group)))
}

// ---------------------------------------------------------------- formula

/** What a new formula card starts as: something useful to take apart. */
export const starterFormula: NonNullable<FormulaWidget['meta']> = {
  name: 'Savings rate (%)',
  formula: '=ROUND((QUERY("income") + QUERY("expenses")) / QUERY("income") * 100, 1)',
  queries: Object.fromEntries(
    (['income', 'expenses'] as const).map((name) => [
      name,
      { timeFrame: { start: '2024-01', end: '2024-12', mode: 'yearToDate' as const }, conditionsOp: 'and' as const, conditions: [cond('amount', name === 'income' ? 'gt' : 'lt', 0), cond('account', 'onBudget', ''), cond('transfer', 'is', false)] },
    ]),
  ),
}

// ---------------------------------------------------------------- hooks

/** One cached report computation. Refetched with everything else whenever the budget changes. */
export function useReport<A, T>(kind: string, args: A, fn: (args: A) => Promise<T>, enabled = true) {
  return useQuery({ queryKey: ['report', kind, args], queryFn: () => fn(args), placeholderData: keepPreviousData, enabled })
}

/**
 * The dashboard widget a report screen is editing (`/reports/<kind>/:id`). Changes show at once and are saved
 * straight to the widget, so there is no Save button.
 */
export function useWidgetMeta<W extends Widget>(type: W['type']) {
  const { id } = useParams()
  const { data: widget } = useWidget(id)
  const [local, setLocal] = useState<Partial<NonNullable<W['meta']>>>({})
  const ok = widget?.type === type
  const meta = { ...(ok ? (widget.meta as W['meta']) : null), ...local } as Partial<NonNullable<W['meta']>>
  const update = (patch: Partial<NonNullable<W['meta']>>) => {
    setLocal((l) => ({ ...l, ...patch }))
    if (ok) void mutate('dashboard-update-widget', { id: widget.id, meta: { ...meta, ...patch } } as WidgetPatch)
  }
  return { meta, update, state: widget === undefined ? 'loading' : ok ? 'ready' : 'missing' } as const
}

/** Resolve a widget's time frame against today and the budget's first transaction. */
export function useRange(tf: Partial<TimeFrame> | undefined) {
  const { data: earliest } = useEarliest()
  return resolveRange(tf, earliest)
}

export const rangeText = (start: string, end: string) => {
  const [s, e] = [months.getMonth(start), months.getMonth(end)]
  return s === e ? monthYear(s) : `${months.format(s, months.getYear(s) === months.getYear(e) ? 'MMM' : 'MMM yyyy')} to ${months.format(e, 'MMM yyyy')}`
}
