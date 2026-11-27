// The parts of the schedules data layer the shell and the rules feature need at start-up. Kept apart from data.ts because
// that file imports Actual's shared schedule logic, which drags the rule engine (formulas, templates) into whatever loads it.
import type { RecurConfig } from '@actual-app/core/types/models'
import { mutate } from '../../data'
import { send } from '../../engine'
import { date as formatDate, months } from '../../format'

/**
 * Moves paid schedules forward and posts the ones set to post automatically, once a day.
 * ponytail: the engine only does this after a server sync, which this app does not have yet, so the
 * shell calls it when a budget opens (and the editor after saving a schedule that posts by itself). Drop it when sync lands.
 */
export async function runScheduleService() {
  const meta = await send('load-prefs')
  const today = months.currentDay()
  if (!meta || meta.lastScheduleRun === today) return
  await send('save-prefs', { lastScheduleRun: today })
  await mutate('schedule/force-run-service')
}

const ordinal = (n: number) => `${n}${(n % 100 > 10 && n % 100 < 14 ? undefined : ['th', 'st', 'nd', 'rd'][n % 10]) ?? 'th'}`
export const weekdays = { SU: 'Sunday', MO: 'Monday', TU: 'Tuesday', WE: 'Wednesday', TH: 'Thursday', FR: 'Friday', SA: 'Saturday' } as const
export const nth = (value: number) => (value === -1 ? 'last' : ordinal(value))
const list = (parts: string[]) => (parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(' and '))

/** A recurrence in words, the way Actual phrases it: "Every 2 months on the 1st and last day, 12 times (after weekend)". */
export function describeRecurrence(c: RecurConfig) {
  const n = c.interval || 1
  const every = (unit: string) => `Every ${n === 1 ? unit : `${n} ${unit}s`}`
  let text: string
  if (c.frequency === 'daily') text = every('day')
  else if (c.frequency === 'weekly') text = `${every('week')} on ${months.format(c.start, 'EEEE')}`
  else if (c.frequency === 'yearly') text = `${every('year')} on ${months.format(c.start, 'd MMMM')}`
  else if (!c.patterns?.length) text = `${every('month')} on the ${ordinal(months.getDay(c.start))}`
  else {
    const patterns = [...c.patterns].sort((a, b) => (a.value === -1 ? 99 : a.value) - (b.value === -1 ? 99 : b.value))
    text = `${every('month')} on the ${list(patterns.map((p) => `${nth(p.value)} ${p.type === 'day' ? 'day' : weekdays[p.type]}`.replace(/(\d\w\w) day$/, '$1')))}`
  }
  if (c.endMode === 'after_n_occurrences') text += c.endOccurrences === 1 ? ', once' : `, ${c.endOccurrences} times`
  if (c.endMode === 'on_date' && c.endDate) text += `, until ${formatDate(c.endDate)}`
  if (c.skipWeekend) text += ` (${c.weekendSolveMode === 'before' ? 'before' : 'after'} weekend)`
  return text
}
