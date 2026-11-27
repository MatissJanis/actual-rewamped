import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { q } from '@actual-app/core/shared/query'
import {
  DEFAULT_UPCOMING_SCHEDULE_DAYS,
  UPCOMING_LENGTH_PRESET_LABELS,
  computeSchedulePreviewTransactions,
  extractScheduleConds,
  getHasTransactionsQuery,
  getScheduledAmount,
  getStatus,
} from '@actual-app/core/shared/schedules'
import type { ScheduleStatusType } from '@actual-app/core/shared/schedules'
import type { RecurConfig, RuleConditionEntity, ScheduleEntity } from '@actual-app/core/types/models'
import { mutate } from '../../data'
import { send } from '../../engine'
import { date as formatDate, money, months } from '../../format'
import { describeRecurrence } from './words'

export type Schedule = ScheduleEntity & { status: ScheduleStatusType }
export type Occurrence = { id: string; schedule: Schedule; date: string; amount: number }

async function fetchSchedules() {
  const [{ data }, prefs] = await Promise.all([
    send('query', q('schedules').select('*').serialize()) as Promise<{ data: ScheduleEntity[] }>,
    send('preferences/get'),
  ])
  const upcomingLength = prefs.upcomingScheduledTransactionLength ?? DEFAULT_UPCOMING_SCHEDULE_DAYS
  const { data: paid } = (await send('query', getHasTransactionsQuery(data).serialize())) as { data: ({ schedule: string } | null)[] }
  const has = new Set(paid.map((r) => r?.schedule))
  // A one-off schedule that has been paid is finished. The engine only flags it `completed` on a later daily run, so say it here.
  const withStatus = (length: string | null) => (s: ScheduleEntity): Schedule => {
    const status = getStatus(s.next_date, s.completed, has.has(s.id), length ?? s.custom_upcoming_length ?? upcomingLength)
    return { ...s, status: status === 'paid' && !isRecurring(s._date) ? 'completed' : status }
  }
  const done = (s: Schedule) => Number(s.status === 'completed')
  const schedules = data.map(withStatus(null)).sort((a, b) => done(a) - done(b) || (a.next_date ?? '').localeCompare(b.next_date ?? ''))

  // The "coming up" timeline always looks a month ahead, whatever the upcoming length is set to.
  const month = data.map(withStatus('oneMonth')).map((s) => ({ ...s, custom_upcoming_length: null }))
  const byId = new Map(schedules.map((s) => [s.id, s]))
  const comingUp: Occurrence[] = computeSchedulePreviewTransactions(month, new Map(month.map((s) => [s.id, s.status])), 'oneMonth')
    .map((t) => ({ id: t.id, schedule: byId.get(t.schedule)!, date: t.date, amount: t.amount }))
    .filter((t) => t.date)
    .reverse()
  return { schedules, comingUp, upcomingLength }
}

/** Every schedule with its status (Actual's own `getStatus`), the next month of occurrences, and the upcoming length in force. */
export const useSchedules = () => useQuery({ queryKey: ['schedules'], queryFn: fetchSchedules })

/** The next `count` dates a recurrence lands on, from today (the engine computes them). Pass `null` to skip. */
export const useUpcomingDates = (config: RecurConfig | null, count: number) =>
  useQuery({
    queryKey: ['schedule-dates', config, count],
    queryFn: () => send('schedule/get-upcoming-dates', { config: config!, count }) as Promise<string[]>,
    enabled: !!config,
    placeholderData: keepPreviousData,
    select: (dates) => [...new Set(dates)], // weekend handling can move several days onto the same Friday or Monday
  })

// ---- words ----

export * from './words'

export const isRecurring = (d: ScheduleEntity['_date'] | null | undefined): d is RecurConfig => typeof d === 'object' && d !== null
export const describeDate = (d: ScheduleEntity['_date'] | null | undefined) => (isRecurring(d) ? describeRecurrence(d) : d ? `Once on ${formatDate(d)}` : 'No date')

/** "Today", "Tomorrow", "In 5 days", "3 days late". */
export function relativeDay(day: string) {
  const n = months.differenceInCalendarDays(day, months.currentDay())
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 0 ? `In ${n} days` : `${-n} days late`
}

/** `−120.00`, `about −120.00`, `−80.00 to −120.00`. */
export function amountText(amount: ScheduleEntity['_amount'] | null | undefined, op: string) {
  if (amount && typeof amount === 'object') return `${money(amount.num1)} to ${money(amount.num2)}`
  return `${op === 'isapprox' ? 'about ' : ''}${money(amount)}`
}

const units = { day: 'day', week: 'week', month: 'month', year: 'year' } as const
export type UpcomingUnit = keyof typeof units
/** "1 week", "End of the current month", "3 months". */
export function upcomingLabel(value: string) {
  if (value in UPCOMING_LENGTH_PRESET_LABELS) return UPCOMING_LENGTH_PRESET_LABELS[value as keyof typeof UPCOMING_LENGTH_PRESET_LABELS]
  const [n, unit] = value.split('-')
  return `${n} ${unit ?? 'day'}${Number(n) === 1 ? '' : 's'}`
}

// ---- the editor's form ----

export type AmountOp = 'is' | 'isapprox' | 'isbetween'
export type Fields = {
  name: string
  payee: string | null
  account: string | null
  amountOp: AmountOp
  /** Absolute cents; `outflow` carries the sign. `amount2` is the far end of "is between". */
  amount: number
  amount2: number
  outflow: boolean
  date: string | RecurConfig
  posts: boolean
  /** Per-schedule upcoming length, or null to follow the budget's setting. */
  upcoming: string | null
}

export function fieldsOf(s?: ScheduleEntity): Fields {
  const amount = s?._amount ?? 0
  const [a, b] = typeof amount === 'object' ? [amount.num1, amount.num2] : [amount, amount]
  return {
    name: s?.name ?? '',
    payee: s?._payee ?? null,
    account: s?._account ?? null,
    amountOp: (s?._amountOp as AmountOp | undefined) ?? 'isapprox',
    amount: Math.abs(a),
    amount2: Math.abs(b),
    outflow: getScheduledAmount(amount) <= 0,
    date: s?._date ?? months.currentDay(),
    posts: s?.posts_transaction ?? false,
    upcoming: s?.custom_upcoming_length ?? null,
  }
}

export const defaultRecurrence = (start: string): RecurConfig => ({ start, frequency: 'monthly', interval: 1, patterns: [], skipWeekend: false, weekendSolveMode: 'after', endMode: 'never', endOccurrences: 1, endDate: start })

/** The rule conditions a schedule is made of, merged into the ones it already has (same rules as the official editor). */
export function toConditions(existing: RuleConditionEntity[], f: Fields): RuleConditionEntity[] {
  const conds = extractScheduleConds(existing)
  const sign = f.outflow ? -1 : 1
  const keep = (cond: RuleConditionEntity | null, field: string, op: string, value: unknown) =>
    cond ? { ...cond, value } : value != null || field === 'payee' ? { op, field, value } : null
  return [
    keep(conds.payee, 'payee', 'is', f.payee),
    keep(conds.account, 'account', 'is', f.account),
    keep(conds.date, 'date', 'isapprox', f.date),
    { op: f.amountOp, field: 'amount', value: f.amountOp === 'isbetween' ? { num1: sign * f.amount, num2: sign * f.amount2 } : sign * f.amount },
  ].filter(Boolean) as RuleConditionEntity[]
}

/** Transactions that fit a set of schedule conditions and are not linked to `scheduleId` yet. */
export async function findMatching(conditions: RuleConditionEntity[], scheduleId: string) {
  // The engine stores payee and account conditions under their internal column names; filters want the public ones.
  const publicNames = conditions.map((c) => ({ ...c, field: c.field === ('description' as string) ? 'payee' : c.field === ('acct' as string) ? 'account' : c.field }))
  const { filters } = await send('make-filters-from-conditions', { conditions: publicNames })
  if (!filters.length) return []
  const { data } = await send('query', q('transactions').filter({ $and: filters }).filter({ $or: [{ schedule: null }, { schedule: { $ne: scheduleId } }] }).select(transactionColumns).orderBy({ date: 'desc' }).limit(100).serialize())
  return data as LinkedTransaction[]
}

const transactionColumns = ['id', 'date', 'amount', 'notes', 'schedule', { payee: 'payee.name' }, { account: 'account.name' }]
export type LinkedTransaction = { id: string; date: string; amount: number; notes: string | null; schedule: string | null; payee: string | null; account: string | null }

export const useLinkedTransactions = (scheduleId: string) =>
  useQuery({
    queryKey: ['schedule-transactions', scheduleId],
    queryFn: async () => (await send('query', q('transactions').filter({ schedule: scheduleId }).select(transactionColumns).orderBy({ date: 'desc' }).serialize())).data as LinkedTransaction[],
  })

/** Link transactions to a schedule, or pass `null` to unlink them. */
export const linkTransactions = (ids: string[], schedule: string | null) => mutate('transactions-batch-update', { updated: ids.map((id) => ({ id, schedule: schedule as string })) }) // null unlinks; the engine's type just does not say so
