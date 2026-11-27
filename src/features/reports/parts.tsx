import { useState } from 'react'
import type { ReactNode } from 'react'
import { useParams } from 'react-router'
import type { TimeFrame } from '@actual-app/core/types/models'
import { months } from '../../format'
import { BackLink, Button, EmptyState, Icon, Link, MonthPicker, PageHeader, Pane, Popover, PopoverTrigger, Select, TextField, cx } from '../../ui'
import { ConditionsEditor } from '../rules/ConditionsEditor'
import { FILTER_FIELDS } from '../rules/meta'
import type { Condition } from '../rules/meta'
import { resolveRange, useEarliest } from './data'
import type { Conditions, Filtered } from './data'
import styles from './parts.module.css'

// ---------------------------------------------------------------- header

/** A report screen's header: a way back to the dashboard, a title you can rename, and the controls row on the canvas under it. */
export function ReportHeader({ title, onRename, children }: { title: string; onRename?: (name: string) => void; children?: ReactNode }) {
  return (
    <>
      <PageHeader
        toolbar={
          <>
            <BackLink to="/reports">Reports</BackLink>
            {onRename && <Rename name={title} onRename={onRename} />}
          </>
        }
        title={title}
      />
      {children && <div className={styles.bar}>{children}</div>}
    </>
  )
}

/** A small "rename" button that opens a one-field popover. */
export function Rename({ name, onRename, label = 'Rename', accent }: { name: string; onRename: (name: string) => void; label?: string; /** The screen's primary action (naming a new report to save it). */ accent?: boolean }) {
  const [text, setText] = useState(name)
  return (
    <PopoverTrigger onOpenChange={(open) => open && setText(name)}>
      {accent ? <Button variant="accent">{label}</Button> : <Button variant="quiet" size="sm"><Icon name="edit" size={14} />{label}</Button>}
      <Popover aria-label={label}>
        {(close) => (
          <form
            className={styles.rename}
            onSubmit={(e) => {
              e.preventDefault()
              if (text.trim()) onRename(text.trim())
              close()
            }}
          >
            <TextField aria-label="Name" value={text} onChange={setText} autoFocus />
            <Button type="submit" variant="accent" size="sm">Save</Button>
          </form>
        )}
      </Popover>
    </PopoverTrigger>
  )
}

export function Missing() {
  return (
    <Pane main>
      <EmptyState icon="reports" title="That report is gone" action={<Link to="/reports"><Button variant="accent">Back to reports</Button></Link>}>
        It may have been removed from the dashboard on another device.
      </EmptyState>
    </Pane>
  )
}

/** The drenched panel: the one rich colour moment of a report. */
export function Drench({ children, className, hero }: { children: ReactNode; className?: string; /** Morphs between the dashboard card and the report screen. */ hero?: boolean }) {
  return <section className={cx(styles.drench, className)} style={hero ? { viewTransitionName: 'hero' } : undefined}>{children}</section>
}

/** A few exclusive choices as a pill row. */
export function Segmented<K extends string>({ items, value, onChange, ...rest }: { items: readonly { id: K; label: string }[]; value: K; onChange: (id: K) => void; 'aria-label': string }) {
  return (
    <div role="radiogroup" aria-label={rest['aria-label']} className={styles.segmented}>
      {items.map((it) => (
        <button key={it.id} type="button" role="radio" aria-checked={it.id === value} onClick={() => onChange(it.id)}>{it.label}</button>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- date range

const presets = [
  { id: '1', label: 'This month' },
  { id: '3', label: 'Last 3 months' },
  { id: '6', label: 'Last 6 months' },
  { id: '12', label: 'Last 12 months' },
  { id: 'yearToDate', label: 'Year to date' },
  { id: 'lastMonth', label: 'Last month' },
  { id: 'lastYear', label: 'Last year' },
  { id: 'priorYearToDate', label: 'Prior year to date' },
  { id: 'full', label: 'All time' },
  { id: 'static', label: 'Fixed months' },
]

/**
 * Date range of a report: live presets that move with today, or two fixed months.
 * Picking a month by hand pins the range ("Fixed months").
 */
export function RangeControl({ value, onChange }: { value: Partial<TimeFrame> | undefined; onChange: (tf: TimeFrame) => void }) {
  const { data: earliest } = useEarliest()
  const [start, end] = resolveRange(value, earliest).map((d) => months.getMonth(d))
  const mode = value?.mode ?? 'sliding-window'
  const span = String(months.differenceInCalendarMonths(end, start) + 1)
  const id = mode === 'sliding-window' ? span : mode
  const items = presets.some((p) => p.id === id) ? presets : [{ id, label: `Last ${span} months` }, ...presets]
  const cur = months.currentMonth()
  return (
    <div className={styles.range}>
      <Select
        aria-label="Date range"
        items={items}
        value={id}
        onChange={(next) => {
          const n = Number(next)
          if (n) return onChange({ start: months.subMonths(cur, n - 1), end: cur, mode: 'sliding-window' })
          if (next === 'static') return onChange({ start, end, mode: 'static' })
          const mode = next as TimeFrame['mode']
          const [s, e] = resolveRange({ mode }, earliest)
          onChange({ start: s, end: e, mode })
        }}
      />
      <MonthPicker aria-label="From" value={start} max={end} onChange={(m) => onChange({ start: m, end, mode: 'static' })} />
      <span className={styles.to}>to</span>
      <MonthPicker aria-label="To" value={end} min={start} onChange={(m) => onChange({ start, end: m, mode: 'static' })} />
    </div>
  )
}

// ---------------------------------------------------------------- filters

/**
 * The filters of a report: a button that opens the shared conditions editor (the same one rules use).
 * Edits are applied when the popover closes, so a half-typed condition never reaches the query or the widget.
 */
export function Filters({ conditions = [], conditionsOp = 'and', onChange, label = 'Filter' }: Filtered & { onChange: (next: Required<Filtered>) => void; label?: string }) {
  const [draft, setDraft] = useState<Required<Filtered> | null>(null)
  const now = draft ?? { conditions, conditionsOp }
  return (
    <PopoverTrigger
      onOpenChange={(open) => {
        if (!open && draft) onChange(draft)
        setDraft(null)
      }}
    >
      <Button className={conditions.length ? styles.filtered : undefined}>
        <Icon name="filter" size={16} />{label}{conditions.length > 0 && <b className={styles.count}>{conditions.length}</b>}
      </Button>
      <Popover aria-label="Filters" placement="bottom start" className={styles.filterPopover}>
        <div className={styles.filterBody}>
        <ConditionsEditor
          fields={FILTER_FIELDS}
          value={now.conditions as Condition[]}
          onChange={(next) => setDraft({ ...now, conditions: next as Conditions })}
          op={now.conditionsOp}
          onOpChange={(op) => setDraft({ ...now, conditionsOp: op })}
        />
        {!now.conditions.length && <p className={styles.quiet}>No filters: every transaction counts.</p>}
        </div>
      </Popover>
    </PopoverTrigger>
  )
}

/** Remounts a screen when its `:id` changes, so unsaved edits never leak from one report into another. */
export function Keyed({ of: Screen }: { of: () => ReactNode }) {
  return <Screen key={useParams().id} />
}
