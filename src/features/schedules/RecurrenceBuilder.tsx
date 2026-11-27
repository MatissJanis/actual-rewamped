import type { ReactNode } from 'react'
import type { RecurConfig, RecurPattern } from '@actual-app/core/types/models'
import { date as formatDate, months } from '../../format'
import { Button, DateInput, Icon, Select, Switch, TextField } from '../../ui'
import styles from './RecurrenceBuilder.module.css'
import { describeRecurrence, nth, useUpcomingDates, weekdays } from './data'

/** One form row: label and description on the left, controls on the right, a hairline above. */
export function Field({ label, description, children }: { label: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <div className={styles.fieldText}><b>{label}</b>{description && <span>{description}</span>}</div>
      <div className={styles.controls}>{children}</div>
    </div>
  )
}

const frequencies: { id: RecurConfig['frequency']; one: string; many: string }[] = [
  { id: 'daily', one: 'day', many: 'days' }, { id: 'weekly', one: 'week', many: 'weeks' }, { id: 'monthly', one: 'month', many: 'months' }, { id: 'yearly', one: 'year', many: 'years' },
]
const dayValues = [-1, ...Array.from({ length: 31 }, (_, i) => i + 1)].map((v) => ({ id: v, label: v === -1 ? 'Last' : nth(v) }))
const dayTypes: { id: RecurPattern['type']; label: string }[] = [{ id: 'day', label: 'day' }, ...Object.entries(weekdays).map(([id, label]) => ({ id: id as RecurPattern['type'], label }))]
const endModes: { id: NonNullable<RecurConfig['endMode']>; label: string }[] = [{ id: 'never', label: 'Never' }, { id: 'after_n_occurrences', label: 'After' }, { id: 'on_date', label: 'On a date' }]
const weekendModes = [{ id: 'after' as const, label: 'to the Monday after' }, { id: 'before' as const, label: 'to the Friday before' }]
const whole = (text: string) => Math.max(1, Math.floor(Number(text)) || 1)

type Props = {
  /** Actual's recurrence config (`RecurConfig`: start, frequency, interval, patterns, weekend handling, end). */
  value: RecurConfig
  onChange: (config: RecurConfig) => void
  /** Adds a row with the next four dates the config lands on. */
  preview?: boolean
}

/**
 * Actual's recurrence builder: start, interval and frequency, days of the month, weekend handling, and when it ends.
 * Renders a stack of `Field` rows; put it inside a padded Pane or a Popover. In a narrow container (under 520px) each row stacks its label over its controls. `defaultRecurrence(start)` in `./data` makes a fresh value.
 */
export function RecurrenceBuilder({ value: c, onChange, preview }: Props) {
  const dates = useUpcomingDates(preview ? c : null, 4)
  const set = (patch: Partial<RecurConfig>) => onChange({ ...c, ...patch })
  const patterns = c.patterns ?? []
  const setPattern = (i: number, patch: Partial<RecurPattern>) => set({ patterns: patterns.map((p, j) => (j === i ? { ...p, ...patch } : p)) })
  const interval = c.interval ?? 1
  return (
    <div className={styles.builder}>
      <Field label="Starts"><DateInput aria-label="Start date" value={c.start} onChange={(start) => start && set({ start })} /></Field>
      <Field label="Every" description={c.frequency === 'weekly' ? `On ${months.format(c.start, 'EEEE')}, the weekday it starts on.` : c.frequency === 'yearly' ? `On ${months.format(c.start, 'd MMMM')}, the day it starts on.` : undefined}>
        <TextField aria-label="Interval" type="number" className={styles.number} value={String(interval)} onChange={(t) => set({ interval: whole(t) })} />
        <Select aria-label="Frequency" items={frequencies.map((x) => ({ id: x.id, label: interval === 1 ? x.one : x.many }))} value={c.frequency} onChange={(frequency) => set({ frequency })} />
      </Field>
      {c.frequency === 'monthly' && (
        <Field label="On" description={patterns.length ? 'Each of these days, every time it repeats.' : `The ${nth(months.getDay(c.start))}, the day it starts on. Add days to choose others, such as the last day or the first Monday.`}>
          <div className={styles.patterns}>
            {patterns.map((p, i) => (
              <div key={i} className={styles.pattern}>
                <span className={styles.joiner}>the</span>
                <Select aria-label="Which" className={styles.narrow} items={dayValues} value={p.value} onChange={(value) => setPattern(i, { value })} />
                <Select aria-label="Day" items={dayTypes} value={p.type} onChange={(type) => setPattern(i, { type })} />
                <Button variant="quiet" size="sm" iconOnly aria-label="Remove this day" onPress={() => set({ patterns: patterns.filter((_, j) => j !== i) })}><Icon name="close" size={16} /></Button>
              </div>
            ))}
            <Button size="sm" onPress={() => set({ patterns: [...patterns, { value: months.getDay(c.start), type: 'day' }] })}><Icon name="plus" size={16} />Add a day</Button>
          </div>
        </Field>
      )}
      <Field label="Move off weekends" description="When a date lands on a Saturday or Sunday.">
        {c.skipWeekend && <Select aria-label="Move weekend dates" items={weekendModes} value={c.weekendSolveMode ?? 'after'} onChange={(weekendSolveMode) => set({ weekendSolveMode })} />}
        <Switch aria-label="Move off weekends" isSelected={!!c.skipWeekend} onChange={(skipWeekend) => set({ skipWeekend, weekendSolveMode: c.weekendSolveMode ?? 'after' })} />
      </Field>
      <Field label="Ends">
        <Select aria-label="Ends" items={endModes} value={c.endMode ?? 'never'} onChange={(endMode) => set({ endMode, endOccurrences: c.endOccurrences ?? 1, endDate: c.endDate ?? c.start })} />
        {c.endMode === 'after_n_occurrences' && (
          <>
            <TextField aria-label="Number of times" type="number" className={styles.number} value={String(c.endOccurrences ?? 1)} onChange={(t) => set({ endOccurrences: whole(t) })} />
            <span className={styles.joiner}>{c.endOccurrences === 1 ? 'time' : 'times'}</span>
          </>
        )}
        {c.endMode === 'on_date' && <DateInput aria-label="End date" value={c.endDate ?? c.start} onChange={(endDate) => endDate && set({ endDate })} />}
      </Field>
      {preview && (
        <Field label="Next dates" description={describeRecurrence(c)}>
          {dates.data?.length ? <ol className={styles.dates}>{dates.data.map((d, i) => <li key={d + i}>{formatDate(d)}</li>)}</ol> : <span className={styles.joiner}>{dates.isPending ? ' ' : 'No dates left with these settings.'}</span>}
        </Field>
      )}
    </div>
  )
}
