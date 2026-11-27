import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { q } from '@actual-app/core/shared/query'
import type { ObjectExpression, Query } from '@actual-app/core/shared/query'
import { computeSchedulePreviewTransactions, getHasTransactionsQuery, getStatus } from '@actual-app/core/shared/schedules'
import { amountToInteger, currencyToAmount } from '@actual-app/core/shared/util'
import type { RuleConditionEntity, ScheduleEntity, TransactionEntity, TransactionFilterEntity } from '@actual-app/core/types/models'
import { usePrefs } from '../../data'
import { send } from '../../engine'
import { months, parseDate } from '../../format'

export type Tx = TransactionEntity
export type View = 'all' | 'on-budget' | 'off-budget' | 'uncategorized'
export type SortField = 'date' | 'account' | 'payee' | 'category' | 'notes' | 'amount' | 'cleared'
export type Sort = { field: SortField; dir: 'asc' | 'desc' }
export const defaultSort: Sort = { field: 'date', dir: 'desc' }

/** Everything that decides which transactions a table shows. Plain data, so it doubles as a query key. */
export type Spec = {
  /** A `View`, or an account id. */
  scope: string
  conditions: RuleConditionEntity[]
  conditionsOp: 'and' | 'or'
  search: string
  sort: Sort
}

const open = (onBudget: boolean): ObjectExpression => ({ $and: [{ 'account.offbudget': !onBudget }, { 'account.closed': false }] })

/** Same scoping as the official client's `accountFilter`. */
function scopeFilter(scope: string): ObjectExpression | null {
  if (scope === 'all') return null
  if (scope === 'on-budget') return open(true)
  if (scope === 'off-budget') return open(false)
  if (scope === 'uncategorized') {
    return { 'account.offbudget': false, category: null, is_parent: false, $or: [{ 'payee.transfer_acct.offbudget': true, 'payee.transfer_acct': null }] }
  }
  return { account: scope }
}

/** Transactions of a view or account, before search and filters. */
export function scopeQuery(scope: string) {
  const filter = scopeFilter(scope)
  return filter ? q('transactions').filter(filter) : q('transactions')
}

/** Same matching as the official client's `transactionsSearch`: payee, notes, category, account, a date, or an amount. */
function searchFilter(search: string): ObjectExpression {
  const like = { $like: `%${search.replace(/[\\%?]/g, '\\$&')}%` }
  const amount = /\p{L}/u.test(search) ? null : currencyToAmount(search.trim())
  const day = /^\d+[./-]\d+([./-]\d+)?$/.test(search.trim()) ? parseDate(search) : null
  const exact: ObjectExpression[] = []
  if (day) exact.push({ date: day })
  if (amount != null) exact.push({ amount: { $transform: '$abs', $eq: Math.abs(amountToInteger(amount)) } })
  if (amount != null && Number.isInteger(amount)) exact.push({ amount: { $transform: { $abs: { $idiv: ['$', 100] } }, $eq: Math.abs(amount) } })
  return { $or: { 'payee.name': like, 'payee.transfer_acct.name': like, notes: like, 'category.name': like, 'account.name': like, $or: exact } }
}

const sortFields: Record<SortField, string> = { date: 'date', account: 'account.name', payee: 'payee.name', category: 'category.name', notes: 'notes', amount: 'amount', cleared: 'cleared' }

/** The spec as an engine query: scope, then filters (through the engine's rule-condition compiler), then search. Unordered. */
export async function filteredQuery(spec: Pick<Spec, 'scope' | 'conditions' | 'conditionsOp' | 'search'>): Promise<Query> {
  let query = scopeQuery(spec.scope)
  if (spec.conditions.length) {
    const { filters } = await send('make-filters-from-conditions', { conditions: spec.conditions })
    query = query.filter({ [spec.conditionsOp === 'or' ? '$or' : '$and']: filters })
  }
  if (spec.search.trim()) query = query.filter(searchFilter(spec.search.trim()))
  return query
}

function ordered(query: Query, { field, dir }: Sort) {
  if (field === 'cleared') query = query.orderBy({ reconciled: dir })
  query = query.orderBy({ [sortFields[field]]: dir })
  if (field !== 'date') query = query.orderBy({ date: 'desc' })
  return query.orderBy({ sort_order: dir }).orderBy({ id: dir })
}

export const PAGE = 200
export type Page = { rows: Tx[]; /** Running balance after each top-level row, by id; null when not asked for. */ balances: Record<string, number> | null }

/**
 * One page of a spec's transactions, splits grouped under their parent (`subtransactions`).
 * With `withBalance` (date order, nothing filtered) the engine also works out the running balance of every row on the page
 * with its `$sumOver` window, the way the official client does, so a page never depends on the pages before it.
 */
async function fetchPage(spec: Spec, page: number, withBalance: boolean): Promise<Page> {
  const base = ordered(await filteredQuery(spec), spec.sort)
  const window = (query: Query) => query.limit(PAGE).offset(page * PAGE).serialize()
  const [{ data: rows }, sums, total] = await Promise.all([
    send('query', window(base.options({ splits: 'grouped' }).select('*'))) as Promise<{ data: Tx[] }>,
    withBalance ? (send('query', window(base.options({ splits: 'none' }).select(['id', 'amount', { sum: { $sumOver: '$amount' } }]))) as Promise<{ data: { id: string; amount: number; sum: number }[] }>) : null,
    withBalance && spec.sort.dir === 'asc' ? sum(base.options({ splits: 'none' })) : 0,
  ])
  // `$sumOver` adds up from each row to the end of the list: that is the balance itself newest-first, and what is still to come oldest-first.
  const balances = sums && Object.fromEntries(sums.data.map((r) => [r.id, spec.sort.dir === 'asc' ? total - r.sum + r.amount : r.sum]))
  return { rows, balances }
}

/**
 * The first `pages` pages of a spec. Only pages near what is on screen (`visible`, page indexes) are live: an edit refetches
 * those and nothing else, however far the list has been scrolled. The rest keep what they last loaded until scrolled back to.
 */
export function useTransactionPages(spec: Spec, pages: number, visible: readonly [number, number], withBalance: boolean) {
  return useQueries({
    queries: Array.from({ length: pages }, (_, i) => ({
      queryKey: ['transactions', spec, withBalance, i],
      queryFn: () => fetchPage(spec, i, withBalance),
      enabled: i >= visible[0] - 1 && i <= visible[1] + 1,
      placeholderData: keepPreviousData,
    })),
  })
}

const sum = async (query: Query) => ((await send('query', query.calculate({ $sum: '$amount' }).serialize())) as { data: number | null }).data ?? 0

/** Header figures. `filtered` is the total of what search and filters match, or null when nothing narrows the list. */
export function useTotals(spec: Spec) {
  const narrowed = spec.conditions.length > 0 || spec.search.trim() !== ''
  return useQuery({
    queryKey: ['transaction-totals', spec.scope, spec.conditions, spec.conditionsOp, spec.search],
    queryFn: async () => {
      const scope = scopeQuery(spec.scope)
      const [balance, cleared, filtered] = await Promise.all([sum(scope), sum(scope.filter({ cleared: true })), narrowed ? filteredQuery(spec).then(sum) : null])
      return { balance, cleared, uncleared: balance - cleared, filtered }
    },
    placeholderData: keepPreviousData,
  })
}

/** Ids of every top-level transaction a spec matches (for select all). */
export async function fetchAllIds(spec: Spec) {
  const query = (await filteredQuery(spec)).options({ splits: 'none' }).select('id')
  const { data } = (await send('query', query.serialize())) as { data: { id: string }[] }
  return data.map((r) => r.id)
}

// A selection can be every transaction in a huge account. One query naming tens of thousands of ids overruns the engine's
// SQLite, so anything "by ids" goes in slices and is put back together here.
const SLICE = 500
async function inSlices<T>(ids: string[], run: (slice: string[]) => Promise<T[]>) {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += SLICE) out.push(...(await run(ids.slice(i, i + SLICE))))
  return out
}
const rowsOf = async <T,>(query: Query) => ((await send('query', query.serialize())) as { data: T[] }).data

/**
 * What a selection adds up to, by the same rule as every balance in the app: split lines count, their parent does not.
 * A selected split counts through its lines; a selected line counts once whether or not its parent is selected too.
 */
export async function selectionTotal(ids: string[]) {
  const rows = await inSlices(ids, (slice) =>
    rowsOf<{ id: string; amount: number }>(q('transactions').filter({ $or: [{ id: { $oneof: slice } }, { parent_id: { $oneof: slice } }] }).select(['id', 'amount'])),
  )
  return [...new Map(rows.map((r) => [r.id, r.amount])).values()].reduce((a, b) => a + b, 0)
}

/** How many of these are reconciled (locked), split lines included. */
export const countReconciled = async (ids: string[]) =>
  (await inSlices(ids, (slice) => rowsOf<{ id: string }>(q('transactions').filter({ id: { $oneof: slice }, reconciled: true }).options({ splits: 'all' }).select('id')))).length

/** Transactions by id, splits grouped: asking for a split line returns its whole split. */
export async function fetchByIds(ids: string[]) {
  const groups = await inSlices(ids, (slice) => rowsOf<Tx>(q('transactions').filter({ id: { $oneof: slice } }).options({ splits: 'grouped' }).select('*')))
  return [...new Map(groups.map((g) => [g.id, g])).values()]
}

export const useSavedFilters = () =>
  useQuery({
    queryKey: ['transaction-filters'],
    queryFn: async () => ((await send('query', q('transaction_filters').select('*').serialize())) as { data: TransactionFilterEntity[] }).data,
  })

export const useTags = () => useQuery({ queryKey: ['tags'], queryFn: () => send('tags-get') })

export const useSchedules = () =>
  useQuery({
    queryKey: ['schedules', 'rows'],
    queryFn: async () => ((await send('query', q('schedules').select('*').serialize())) as { data: ScheduleEntity[] }).data,
  })

export type Upcoming = { id: string; schedule: string; date: string; account: string; payee: string; amount: number; status: 'due' | 'missed' | 'upcoming' }

/**
 * Scheduled transactions that are due, missed or coming up (within the budget's "upcoming length"), newest first,
 * worked out by Actual's own schedule helpers. `accountIds` narrows them to the accounts on screen.
 * ponytail: a schedule that transfers INTO an account only shows on the account it leaves from.
 */
export function useUpcoming(accountIds: string[] | null) {
  const { data: prefs } = usePrefs()
  const length = prefs?.upcomingScheduledTransactionLength ?? undefined
  return useQuery({
    queryKey: ['upcoming-transactions', accountIds, length],
    enabled: accountIds !== null,
    queryFn: async (): Promise<Upcoming[]> => {
      const { data: schedules } = (await send('query', q('schedules').filter({ completed: false, '_account.closed': false }).select('*').serialize())) as { data: ScheduleEntity[] }
      if (!schedules.length) return []
      const { data: linked } = (await send('query', getHasTransactionsQuery(schedules).serialize())) as { data: ({ schedule: string } | null)[] }
      const paid = new Set(linked.filter(Boolean).map((r) => r!.schedule))
      const statuses = new Map(schedules.map((s) => [s.id, getStatus(s.next_date, s.completed, paid.has(s.id), s.custom_upcoming_length ?? length)]))
      const wanted = new Set(accountIds)
      const today = months.currentDay()
      return computeSchedulePreviewTransactions(schedules, statuses, length, (s) => wanted.has(s._account)).map((p) => ({
        id: p.id,
        schedule: p.schedule,
        date: p.date,
        account: p.account,
        payee: p.payee,
        amount: p.amount,
        status: p.forceUpcoming || p.date > today ? 'upcoming' : p.date === today ? 'due' : 'missed',
      }))
    },
  })
}
