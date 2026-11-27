import { q } from '@actual-app/core/shared/query'
import type { ForecastSource } from '@actual-app/core/types/models/forecast'
import { send } from '../../engine'
import { monthYear, months, dateShort } from '../../format'
import { between, budgetGroups, buckets, carried, categoryPicker, run, sum, where } from './data'
import type { Filtered } from './data'

// The reports Actual keeps behind experimental flags (and its two newer regular ones), computed the way the
// official client's spreadsheets do. Budget figures come from the engine's budget sheets, forecasts from the
// engine's own forecast handler.

type Range = { start: string; end: string }

// ---------------------------------------------------------------- budget analysis

/** Budgeted against spent per month, with the balance that carries from month to month. Spent is positive. */
export async function budgetAnalysis({ start, end, showHiddenCategories, ...f }: Range & Filtered & { showHiddenCategories?: boolean }) {
  const picked = categoryPicker(f)
  const cats = async (month: string) =>
    (await budgetGroups(month)).flatMap((g) => (g.categories ?? []).filter((c) => (showHiddenCategories || (!c.hidden && !g.hidden)) && picked(c.id, g.id)))
  const list = months.rangeInclusive(months.getMonth(start), months.getMonth(end))
  const [before, ...sheets] = await Promise.all([months.prevMonth(list[0]), ...list].map(cats))
  let running = carried(before)
  const points = list.map((month, i) => {
    const budgeted = sum(sheets[i].map((c) => c.budgeted ?? 0))
    const spent = -sum(sheets[i].map((c) => c.spent ?? 0))
    const balance = budgeted - spent + running
    // a month nobody has budgeted yet has nothing to hand on: the balance passes through
    if (sheets[i].some((c) => c.budgeted || c.spent || c.balance)) running = carried(sheets[i])
    return { key: month, label: months.format(month, list.length > 12 ? 'MMM yy' : 'MMM'), title: monthYear(month), start: months.firstDayOfMonth(month), end: months.lastDayOfMonth(month), budgeted, spent, balance }
  })
  return { points, budgeted: sum(points.map((p) => p.budgeted)), spent: sum(points.map((p) => p.spent)), balance: points[points.length - 1]?.balance ?? 0 }
}

// ---------------------------------------------------------------- balance forecast

/** Projected balances from scheduled transactions (or the tracking budget), straight from the engine. */
export async function forecast({ monthsAhead, accountIds, source, granularity = 'Daily', ...f }: Filtered & { monthsAhead: number; accountIds?: string[]; source?: ForecastSource; granularity?: 'Daily' | 'Monthly' }) {
  const today = months.currentDay()
  const result = await send('forecast/generate', {
    accountIds: accountIds?.length ? accountIds : undefined,
    conditions: f.conditions,
    conditionsOp: f.conditionsOp,
    startDate: today,
    endDate: months.lastDayOfMonth(months.addMonths(months.currentMonth(), monthsAhead)),
    source,
  })
  // one balance per account and day; carry each account forward over the days it has no point
  const names = new Map(result.dataPoints.map((p) => [p.accountId, p.accountName]))
  const byDay = new Map<string, Map<string, number>>()
  for (const p of result.dataPoints) byDay.set(p.date, (byDay.get(p.date) ?? new Map()).set(p.accountId, p.balance))
  const last = new Map<string, number>()
  const days = [...byDay.keys()].sort().map((day) => {
    for (const [id, balance] of byDay.get(day)!) last.set(id, balance)
    return { day, balances: Object.fromEntries(last) as Record<string, number>, total: sum([...last.values()]) }
  })
  const kept = granularity === 'Monthly' ? days.filter((d, i) => i === days.length - 1 || d.day.slice(0, 7) !== days[i + 1].day.slice(0, 7)) : days
  const points = kept.map((d) => ({ ...d, label: (granularity === 'Monthly' ? months.format(d.day, 'MMM yy') : dateShort(d.day)), title: months.format(d.day, 'd MMMM yyyy') }))
  const lowest = points.reduce((low, p) => (p.total < low.total ? p : low), points[0])
  return { points, accounts: [...names].map(([id, name], hue) => ({ id, name, hue })), lowest, start: points[0]?.total ?? 0, end: points[points.length - 1]?.total ?? 0 }
}

// ---------------------------------------------------------------- sankey

export type Flow = { from: string; to: string; value: number }
export type FlowNode = { id: string; name: string; column: number; hue: number | null }

/**
 * Where the money came from and where it went: income categories, into the budget, out to category groups and
 * their biggest categories. `budgeted` mode sends out what was assigned instead of what was spent.
 * ponytail: Actual's Sankey can also re-order layers and show accounts and transfers; this is its default view.
 */
export async function sankey({ start, end, mode = 'spent', top = 5, ...f }: Range & Filtered & { mode?: 'budgeted' | 'spent'; top?: number }) {
  const s = months.firstDayOfMonth(start)
  const e = months.lastDayOfMonth(end)
  const [rows, categories] = await Promise.all([
    run<{ category: string | null; amount: number }[]>(
      q('transactions').filter(await where(f)).filter({ ...between(s, e), 'account.offbudget': false }).groupBy(['category']).select(['category', { amount: { $sum: '$amount' } }]),
    ),
    send('get-categories'),
  ])
  const net = new Map(rows.map((r) => [r.category, r.amount]))
  let out = new Map<string, number>()
  if (mode === 'budgeted') {
    const sheets = await Promise.all(months.rangeInclusive(months.getMonth(s), months.getMonth(e)).map(budgetGroups))
    for (const c of sheets.flat().flatMap((g) => g.categories ?? [])) out.set(c.id, (out.get(c.id) ?? 0) + (c.budgeted ?? 0))
  } else out = new Map(categories.list.filter((c) => !c.is_income).map((c) => [c.id, -(net.get(c.id) ?? 0)]))

  const nodes: FlowNode[] = [{ id: 'budget', name: 'Budget', column: 1, hue: null }]
  const flows: Flow[] = []
  const income = categories.list.filter((c) => c.is_income).map((c) => ({ ...c, value: net.get(c.id) ?? 0 })).filter((c) => c.value > 0)
  income.forEach((c, i) => {
    nodes.push({ id: c.id, name: c.name, column: 0, hue: i })
    flows.push({ from: c.id, to: 'budget', value: c.value })
  })
  categories.grouped.filter((g) => !g.is_income).forEach((g, hue) => {
    const cats = (g.categories ?? []).map((c) => ({ id: c.id, name: c.name, value: out.get(c.id) ?? 0 })).filter((c) => c.value > 0).sort((a, b) => b.value - a.value)
    if (!cats.length) return
    nodes.push({ id: g.id, name: g.name, column: 2, hue })
    flows.push({ from: 'budget', to: g.id, value: sum(cats.map((c) => c.value)) })
    const rest = cats.slice(top)
    for (const c of cats.slice(0, top)) {
      nodes.push({ id: c.id, name: c.name, column: 3, hue })
      flows.push({ from: g.id, to: c.id, value: c.value })
    }
    if (rest.length) {
      nodes.push({ id: `${g.id}:rest`, name: `${rest.length} more`, column: 3, hue })
      flows.push({ from: g.id, to: `${g.id}:rest`, value: sum(rest.map((c) => c.value)) })
    }
  })
  const totalIn = sum(income.map((c) => c.value))
  const totalOut = sum(flows.filter((x) => x.from === 'budget').map((x) => x.value))
  // whatever does not balance is shown, not hidden: money kept, or money drawn from earlier months
  if (totalIn > totalOut) {
    nodes.push({ id: 'kept', name: mode === 'budgeted' ? 'Not budgeted' : 'Not spent', column: 2, hue: null })
    flows.push({ from: 'budget', to: 'kept', value: totalIn - totalOut })
  } else if (totalOut > totalIn) {
    nodes.push({ id: 'drawn', name: 'From earlier months', column: 0, hue: null })
    flows.push({ from: 'drawn', to: 'budget', value: totalOut - totalIn })
  }
  return { nodes, flows, income: totalIn, out: totalOut, start: s, end: e }
}

// ---------------------------------------------------------------- crossover point

const median = (xs: number[]) => {
  if (!xs.length) return 0
  const s = xs.toSorted((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
/** Median after dropping outliers more than three scaled deviations out (the Hampel identifier). */
const hampel = (xs: number[]) => {
  const m = median(xs)
  const spread = 1.4826 * median(xs.map((x) => Math.abs(x - m))) * 3
  return median(xs.filter((x) => x >= m - spread && x <= m + spread))
}

export type CrossoverArgs = Range & {
  expenseCategoryIds: string[]
  incomeAccountIds: string[]
  safeWithdrawalRate?: number
  estimatedReturn?: number | null
  expectedContribution?: number | null
  projectionType?: 'hampel' | 'median' | 'mean'
  expenseAdjustmentFactor?: number
}

/**
 * The crossover point: the month a safe withdrawal from your investments would cover your expenses.
 * History for the chosen months, then a projection of up to fifty years.
 */
export async function crossover({ start, end, expenseCategoryIds, incomeAccountIds, safeWithdrawalRate = 0.04, estimatedReturn, expectedContribution, projectionType = 'hampel', expenseAdjustmentFactor = 1 }: CrossoverArgs) {
  const list = months.rangeInclusive(months.getMonth(start), months.getMonth(end))
  const [s, e] = [months.firstDayOfMonth(list[0]), months.lastDayOfMonth(list[list.length - 1])]
  type Monthly = { date: string; amount: number }[]
  const [expenses, starting, moves] = await Promise.all([
    expenseCategoryIds.length ? run<Monthly>(q('transactions').filter({ category: { $oneof: expenseCategoryIds } }).filter(between(s, e)).groupBy({ $month: '$date' }).select([{ date: { $month: '$date' } }, { amount: { $sum: '$amount' } }])) : [],
    incomeAccountIds.length ? run<number | null>(q('transactions').filter({ account: { $oneof: incomeAccountIds }, date: { $lte: months.lastDayOfMonth(list[0]) } }).calculate({ $sum: '$amount' })) : 0,
    incomeAccountIds.length ? run<Monthly>(q('transactions').filter({ account: { $oneof: incomeAccountIds } }).filter(between(months.firstDayOfMonth(months.nextMonth(list[0])), e)).groupBy({ $month: '$date' }).select([{ date: { $month: '$date' } }, { amount: { $sum: '$amount' } }])) : [],
  ])
  const spendBy = new Map(expenses.map((r) => [r.date, -r.amount]))
  const moveBy = new Map(moves.map((r) => [r.date, r.amount]))
  const monthlyRate = safeWithdrawalRate / 12
  let balance = starting ?? 0
  const points = list.map((month, i) => {
    if (i > 0) balance += moveBy.get(month) ?? 0
    return { key: month, label: months.format(month, 'MMM yy'), title: monthYear(month), income: Math.round(balance * monthlyRate), expenses: spendBy.get(month) ?? 0, nestEgg: balance, projected: false }
  })
  const balances = points.map((p) => p.nestEgg)
  // growth seen in the history, used when no return is given
  const from = balances.find((b) => b !== 0) ?? 0
  const to = balances[balances.length - 1] ?? 0
  const grown = from > 0 && to > 0 && balances.length > 1 ? Math.pow(to / from, 1 / (balances.length - 1)) - 1 : 0
  const monthlyReturn = estimatedReturn != null ? Math.pow(1 + estimatedReturn, 1 / 12) - 1 : Number.isFinite(grown) ? grown : 0
  const spends = points.map((p) => p.expenses)
  const flat = Math.max(0, projectionType === 'mean' ? sum(spends) / (spends.length || 1) : projectionType === 'median' ? median(spends) : hampel(spends)) * expenseAdjustmentFactor
  let at: number | null = null
  let month = list[list.length - 1]
  for (let i = 0; i < 600 && at == null && points.length; i++) {
    month = months.nextMonth(month)
    balance = (balance + (expectedContribution ?? 0)) * (1 + monthlyReturn)
    const income = Math.round(balance * monthlyRate)
    points.push({ key: month, label: months.format(month, 'MMM yy'), title: monthYear(month), income, expenses: Math.round(flat), nestEgg: Math.round(balance), projected: true })
    if (income >= Math.round(flat)) at = points.length - 1
  }
  return {
    points,
    historyLength: list.length,
    crossover: at == null ? null : points[at],
    yearsToGo: at == null ? null : Math.max(0, months.differenceInCalendarMonths(points[at].key, months.currentMonth())) / 12,
    targetNestEgg: at == null ? null : Math.round(Math.round(flat) / monthlyRate),
    monthlyExpenses: Math.round(flat),
    nestEgg: to,
    historicalReturn: Math.pow(1 + (Number.isFinite(grown) ? grown : 0), 12) - 1,
  }
}

// ---------------------------------------------------------------- age of money

/**
 * Age of money: on average, how many days pass between money arriving and being spent. Income is queued
 * oldest first and each expense draws from the front of the queue; the figure is the mean of the last ten ages.
 * ponytail: with an account filter Actual also counts transfers to the filtered-out accounts as spending; here
 * transfers between on-budget accounts are always left out.
 */
export async function ageOfMoney({ start, end, granularity = 'monthly', firstDow, ...f }: Range & Filtered & { granularity?: 'daily' | 'weekly' | 'monthly'; firstDow?: string }) {
  const until = [months.lastDayOfMonth(end), months.currentDay()].sort()[0]
  const side = async (sign: object) =>
    run<{ date: string; amount: number }[]>(
      q('transactions')
        .filter(await where(f))
        .filter({ date: { $lte: until }, 'account.offbudget': false, amount: sign, $or: [{ 'payee.transfer_acct': null }, { 'payee.transfer_acct.offbudget': true }] })
        .select(['date', 'amount']),
    )
  const [income, expenses] = (await Promise.all([side({ $gt: 0 }), side({ $lt: 0 })])).map((rows) => rows.toSorted((a, b) => a.date.localeCompare(b.date)))
  const queue = income.map((t) => ({ date: t.date, left: t.amount }))
  const ages: { date: string; age: number }[] = []
  let head = 0
  let short = false
  for (const x of expenses) {
    let need = -x.amount
    let drawn: string | null = null
    while (need > 0 && head < queue.length) {
      const take = Math.min(queue[head].left, need)
      if (take > 0) {
        queue[head].left -= take
        need -= take
        drawn = queue[head].date
      }
      if (queue[head].left <= 0) head++
    }
    if (need > 0) short = true
    if (drawn) ages.push({ date: x.date, age: Math.max(0, months.differenceInCalendarDays(x.date, drawn)) })
  }
  const from = months.firstDayOfMonth(start)
  const shown = ages.filter((a) => a.date >= from)
  const interval = granularity === 'daily' ? 'Daily' : granularity === 'weekly' ? 'Weekly' : 'Monthly'
  const list = buckets(interval, from, granularity === 'monthly' ? months.lastDayOfMonth(end) : until, firstDow)
  let i = 0
  const points = list.flatMap((b) => {
    while (i < shown.length && shown[i].date <= b.end) i++
    const lastTen = shown.slice(Math.max(0, i - 10), i)
    return lastTen.length ? [{ ...b, age: Math.round(sum(lastTen.map((a) => a.age)) / lastTen.length) }] : []
  })
  const lastTen = shown.slice(-10)
  const change = points.length > 1 ? points[points.length - 1].age - points[points.length - 2].age : 0
  return { points, age: lastTen.length ? Math.round(sum(lastTen.map((a) => a.age)) / lastTen.length) : null, trend: change > 2 ? 'up' : change < -2 ? 'down' : 'stable', short }
}

// The smallest checks that fail if the statistics break.
if (import.meta.env.DEV) console.assert(median([3, 1, 2]) === 2 && hampel([10, 11, 12, 500]) === 11, 'median / hampel')
