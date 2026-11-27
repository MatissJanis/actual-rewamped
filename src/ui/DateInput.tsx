import { useState } from 'react'
import { parseDate as toCalendarDate } from '@internationalized/date'
import { Button as AriaButton, Calendar, CalendarCell, CalendarGrid, CalendarGridBody, CalendarGridHeader, CalendarHeaderCell, DialogTrigger, Heading } from 'react-aria-components'
import { usePrefs } from '../data'
import { date as formatDate, monthShort, monthYear, months, parseDate } from '../format'
import { Button } from './Button'
import styles from './DateInput.module.css'
import { Icon } from './Icon'
import { Popover, PopoverTrigger } from './Popover'
import { cx } from './cx'

const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

type Props = {
  /** `'YYYY-MM-DD'`, or null when empty. */
  value: string | null
  /** Called with a valid day, or null when the field is emptied. Text that is not a date snaps back. */
  onChange: (day: string | null) => void
  /** Visible label. Without one, pass `aria-label`. */
  label?: string
  'aria-label'?: string
  /** `cell`: no chrome until hovered or focused, for dense tables. */
  variant?: 'field' | 'cell'
  isDisabled?: boolean
  className?: string
}

/** A date you can type in the budget's date format (`27/11`, `27.11.26`) or pick from a calendar. Up and down arrows step a day. */
export function DateInput({ value, onChange, label, variant = 'field', isDisabled, className, ...rest }: Props) {
  const { data: prefs } = usePrefs()
  const [text, setText] = useState(value ? formatDate(value) : '')
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setText(value ? formatDate(value) : '')
  }
  const name = label ?? rest['aria-label'] ?? 'Date'

  function commit() {
    const day = text.trim() === '' ? null : parseDate(text)
    if (text.trim() !== '' && day === null) return setText(value ? formatDate(value) : '')
    if (day !== value) onChange(day)
    else setText(value ? formatDate(value) : '')
  }

  return (
    <label className={cx(styles.field, styles[variant], className)}>
      {label && <span className={styles.label}>{label}</span>}
      <span className={styles.control}>
        <input
          className={styles.input}
          aria-label={label ? undefined : name}
          value={text}
          disabled={isDisabled}
          inputMode="numeric"
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            else if (e.key === 'Escape') setText(value ? formatDate(value) : '')
            else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && value) {
              e.preventDefault()
              onChange(months.addDays(value, e.key === 'ArrowUp' ? 1 : -1))
            }
          }}
        />
        <DialogTrigger>
          <AriaButton className={styles.toggle} aria-label={`${name}: open calendar`} isDisabled={isDisabled}><Icon name="calendar" size={16} /></AriaButton>
          <Popover aria-label={`${name} calendar`} placement="bottom end">
            {(close) => (
              <Calendar
                aria-label={name}
                autoFocus
                className={styles.calendar}
                firstDayOfWeek={weekdays[Number(prefs?.firstDayOfWeekIdx ?? 0)]}
                defaultValue={value ? toCalendarDate(value) : undefined}
                onChange={(d) => {
                  onChange(d.toString())
                  close()
                }}
              >
                <header className={styles.calHead}>
                  <Button slot="previous" variant="quiet" iconOnly size="sm"><Icon name="left" size={16} /></Button>
                  <Heading className={styles.calTitle} />
                  <Button slot="next" variant="quiet" iconOnly size="sm"><Icon name="right" size={16} /></Button>
                </header>
                <CalendarGrid className={styles.grid} weekdayStyle="short">
                  <CalendarGridHeader>{(day) => <CalendarHeaderCell className={styles.weekday}>{day}</CalendarHeaderCell>}</CalendarGridHeader>
                  <CalendarGridBody>{(d) => <CalendarCell date={d} className={styles.day} />}</CalendarGridBody>
                </CalendarGrid>
              </Calendar>
            )}
          </Popover>
        </DialogTrigger>
      </span>
    </label>
  )
}

type MonthProps = {
  /** `'YYYY-MM'`. */
  value: string
  onChange: (month: string) => void
  /** Inclusive bounds, `'YYYY-MM'`. Months outside are disabled. */
  min?: string
  max?: string
  'aria-label'?: string
  isDisabled?: boolean
}

/** A button showing the month ("November 2026") that opens a year stepper and a twelve-month grid. */
export function MonthPicker({ value, onChange, min, max, isDisabled, ...rest }: MonthProps) {
  const [year, setYear] = useState(Number(months.getYear(value)))
  const name = rest['aria-label'] ?? 'Month'
  return (
    <PopoverTrigger onOpenChange={(open) => open && setYear(Number(months.getYear(value)))}>
      <Button isDisabled={isDisabled} aria-label={`${name}: ${monthYear(value)}`}><Icon name="calendar" size={16} />{monthYear(value)}</Button>
      <Popover aria-label={name}>
        {(close) => (
          <div className={styles.calendar}>
            <header className={styles.calHead}>
              <Button variant="quiet" iconOnly size="sm" aria-label="Previous year" onPress={() => setYear(year - 1)}><Icon name="left" size={16} /></Button>
              <span className={styles.calTitle} aria-live="polite">{year}</span>
              <Button variant="quiet" iconOnly size="sm" aria-label="Next year" onPress={() => setYear(year + 1)}><Icon name="right" size={16} /></Button>
            </header>
            <div className={styles.months}>
              {Array.from({ length: 12 }, (_, i) => months.getMonthFromIndex(String(year), i)).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={styles.month}
                  aria-pressed={m === value}
                  aria-label={monthYear(m)}
                  data-today={m === months.currentMonth() || undefined}
                  disabled={(min !== undefined && m < min) || (max !== undefined && m > max)}
                  autoFocus={m === value}
                  onClick={() => {
                    onChange(m)
                    close()
                  }}
                >
                  {monthShort(m)}
                </button>
              ))}
            </div>
          </div>
        )}
      </Popover>
    </PopoverTrigger>
  )
}
