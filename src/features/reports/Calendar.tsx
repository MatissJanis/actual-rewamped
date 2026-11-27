import type { CSSProperties } from 'react'
import type { CalendarWidget } from '@actual-app/core/types/models'
import { usePrefs } from '../../data'
import { date as formatDay, money, monthName, monthYear, months } from '../../format'
import { Link, Pane, Skeleton, Stats } from '../../ui'
import { calendar, dateBetween, drill, useReport, useRange, useWidgetMeta } from './data'
import type { Conditions } from './data'
import { Filters, Missing, RangeControl, ReportHeader } from './parts'
import styles from './parts.module.css'

type Meta = Partial<NonNullable<CalendarWidget['meta']>>
type Data = Awaited<ReturnType<typeof calendar>>

function useCalendar(meta: Meta) {
  const [start, end] = useRange(meta.timeFrame)
  return useReport('calendar', { start, end, conditions: meta.conditions, conditionsOp: meta.conditionsOp }, calendar)
}

const weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

/** One month: every day is a link to its transactions, with a rising income bar and a rising spending bar. */
function Month({ month, max, conditions, compact }: { month: Data['months'][number]; max: number; conditions: Conditions; compact?: boolean }) {
  const { data: prefs } = usePrefs()
  const first = Number(prefs?.firstDayOfWeekIdx ?? 0)
  const lead = (new Date(`${month.month}-01T12:00:00`).getDay() - first + 7) % 7
  const today = months.currentDay()
  return (
    <section className={styles.month} data-compact={compact || undefined}>
      <header>
        <Link to={drill([...conditions, ...dateBetween(month.days[0].day, month.days[month.days.length - 1].day)])}>{compact ? monthName(month.month) : monthYear(month.month)}</Link>
        <span data-money=""><b className={styles.pos}>{money(month.income, { sign: true })}</b><b>{money(month.expense)}</b></span>
      </header>
      <div className={styles.days} role="list">
        {weekdays.map((_, i) => <span key={i} className={styles.weekday} aria-hidden="true">{weekdays[(i + first) % 7]}</span>)}
        {month.days.map((d, i) => {
          const label = `${formatDay(d.day)}: ${money(d.income)} in, ${money(-d.expense)} out`
          return (
              <Link
                key={d.day}
                title={label}
                role="listitem"
                to={drill([...conditions, ...dateBetween(d.day, d.day)])}
                aria-label={label}
                className={styles.day}
                data-today={d.day === today || undefined}
                data-empty={(!d.income && !d.expense) || undefined}
                style={{ gridColumnStart: i === 0 ? lead + 1 : undefined, '--in': Math.sqrt(d.income / max), '--out': Math.sqrt(-d.expense / max) } as CSSProperties}
              >
                <span>{Number(d.day.slice(8))}</span>
                <i /><i />
              </Link>
          )
        })}
      </div>
    </section>
  )
}

export function CalendarCard({ widget }: { widget: CalendarWidget }) {
  const { data } = useCalendar(widget.meta ?? {})
  if (!data) return <Skeleton />
  // as many of the latest months as the card has room for
  const count = Math.max(1, Math.floor(widget.width / 4)) * Math.max(1, Math.floor(widget.height / 3))
  return (
    <div className={styles.months} data-card>
      {data.months.slice(-count).map((m) => <Month key={m.month} month={m} max={data.max} conditions={widget.meta?.conditions ?? []} compact />)}
    </div>
  )
}

export function CalendarScreen() {
  const { meta, update, state } = useWidgetMeta<CalendarWidget>('calendar-card')
  const { data } = useCalendar(meta)
  if (state === 'missing') return <Missing />
  return (
    <>
      <ReportHeader title={meta.name || 'Calendar'} onRename={(name) => update({ name })}>
        <RangeControl value={meta.timeFrame} onChange={(timeFrame) => update({ timeFrame })} />
        <Filters conditions={meta.conditions} conditionsOp={meta.conditionsOp} onChange={update} />
      </ReportHeader>
      <Pane main padded>
        {!data ? <Skeleton /> : (
          <>
            <Stats items={[{ label: 'Net', main: true, negative: data.income + data.expense < 0, value: <span data-money="">{money(data.income + data.expense, { sign: true })}</span> }, { label: 'Income', value: <span data-money="">{money(data.income)}</span> }, { label: 'Expenses', value: <span data-money="">{money(data.expense)}</span> }]} />
            <div className={styles.months}>
              {data.months.toReversed().map((m) => <Month key={m.month} month={m} max={data.max} conditions={meta.conditions ?? []} />)}
            </div>
          </>
        )}
      </Pane>
    </>
  )
}
