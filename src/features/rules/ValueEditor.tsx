import type { RecurConfig } from '@actual-app/core/types/models'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useCategories } from '../../data'
import { money, months, parseMoney } from '../../format'
import { AccountPicker, Button, CategoryPicker, Combobox, DateInput, Icon, MonthPicker, PayeePicker, Popover, PopoverTrigger, Select, TextField } from '../../ui'
import { defaultRecurrence } from '../schedules/data'
import { RecurrenceBuilder } from '../schedules/RecurrenceBuilder'
import { useNames, useSavedFilters } from './data'
import styles from './editor.module.css'
import { describeRecur } from './meta'
import type { Field, ValueKind } from './meta'

/** A text box over a non-text value: shows `format(value)`, and on blur parses what was typed (bad input snaps back). */
function ParsedField<T>({ value, onChange, format, parse, label, className }: { value: T; onChange: (v: T) => void; format: (v: T) => string; parse: (text: string) => T | null; label: string; className?: string }) {
  const [text, setText] = useState(format(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setText(format(value))
  }
  function commit() {
    const next = parse(text)
    if (next !== null && next !== value) onChange(next)
    else setText(format(value))
  }
  return <TextField aria-label={label} value={text} onChange={setText} onBlur={commit} className={className} />
}

export function MoneyField({ value, onChange, label }: { value: number; onChange: (cents: number) => void; label: string }) {
  return <ParsedField label={label} value={value ?? 0} onChange={onChange} format={(v) => money(v)} parse={(t) => parseMoney(t, value)} className={styles.number} />
}

const parseNumber = (t: string) => (Number.isFinite(parseFloat(t)) ? parseFloat(t) : null)
export function NumberField({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return <ParsedField label={label} value={value ?? 0} onChange={onChange} format={String} parse={parseNumber} className={styles.number} />
}

type IdProps = { field: Field; value: string | null; onChange: (id: string | null) => void; label: string; autoFocus?: boolean; placeholder?: string }

function IdPicker({ field, label, ...rest }: IdProps) {
  const { data: categories } = useCategories()
  const common = { ...rest, 'aria-label': label, clearable: true }
  if (field === 'payee') return <PayeePicker placeholder="nothing" {...common} />
  if (field === 'account') return <AccountPicker placeholder="nothing" showClosed {...common} />
  if (field === 'category') return <CategoryPicker placeholder="nothing" showHidden {...common} />
  return <Combobox placeholder="nothing" {...common} items={(categories?.grouped ?? []).map((g) => ({ id: g.id, label: g.name }))} />
}

/** Several values as removable tokens, followed by whatever adds another one. */
function Tokens({ values, name, onChange, children }: { values: string[]; name: (v: string) => string; onChange: (next: string[]) => void; children: ReactNode }) {
  return (
    <div className={styles.tokens}>
      {values.map((v) => (
        <span key={v} className={styles.token}>
          <span>{name(v)}</span>
          <button type="button" aria-label={`Remove ${name(v)}`} onClick={() => onChange(values.filter((x) => x !== v))}><Icon name="close" size={12} /></button>
        </span>
      ))}
      {children}
    </div>
  )
}

function TextAdder({ onAdd, label }: { onAdd: (text: string) => void; label: string }) {
  const [text, setText] = useState('')
  const add = () => {
    if (text.trim()) onAdd(text.trim())
    setText('')
  }
  return <TextField aria-label={label} placeholder="Type and press Enter" value={text} onChange={setText} onBlur={add} onKeyDown={(e) => e.key === 'Enter' && add()} className={styles.adder} />
}

/** A repeating date: a button that says it in words and opens the schedules feature's recurrence builder. */
function RecurEditor({ value, onChange, label }: { value: RecurConfig; onChange: (v: RecurConfig) => void; label: string }) {
  return (
    <PopoverTrigger>
      <Button aria-label={`${label}: ${describeRecur(value)}`} className={styles.recurButton}><Icon name="sync" size={16} /><span>{describeRecur(value)}</span></Button>
      <Popover aria-label="Repeats" placement="bottom start">
        <div className={styles.recur}><RecurrenceBuilder value={value} onChange={onChange} preview /></div>
      </Popover>
    </PopoverTrigger>
  )
}

export type DateMode = 'day' | 'month' | 'year' | 'recur'
const MODE_LABELS: Record<DateMode, string> = { day: 'Day', month: 'Month', year: 'Year', recur: 'Repeats' }

function DateValue({ value, onChange, modes, label }: { value: string | RecurConfig; onChange: (v: string | RecurConfig) => void; modes: DateMode[]; label: string }) {
  const mode: DateMode = typeof value !== 'string' ? 'recur' : value.length === 7 ? 'month' : value.length === 4 ? 'year' : 'day'
  const start = (m: DateMode) => onChange(m === 'recur' ? defaultRecurrence(months.currentDay()) : m === 'month' ? months.currentMonth() : m === 'year' ? months.getYear(months.currentDay()) : months.currentDay())
  return (
    <div className={styles.inline}>
      {modes.length > 1 && <Select aria-label="Kind of date" className={styles.mode} items={modes.map((id) => ({ id, label: MODE_LABELS[id] }))} value={mode} onChange={start} />}
      {typeof value !== 'string' ? <RecurEditor label={label} value={value} onChange={onChange} />
        : mode === 'month' ? <MonthPicker aria-label={label} value={value} onChange={onChange} />
        : mode === 'year' ? <ParsedField label={label} value={value} onChange={onChange} format={String} parse={(t) => (/^\d{4}$/.test(t.trim()) ? t.trim() : null)} className={styles.number} />
        : <DateInput aria-label={label} value={value} onChange={(d) => d && onChange(d)} />}
    </div>
  )
}

type Props = {
  field: Field
  kind: ValueKind
  value: unknown
  onChange: (value: unknown) => void
  /** Accessible name for the control(s). */
  label: string
  /** Which kinds of date are allowed. Just a day by default. */
  dateModes?: DateMode[]
}

/** The right control for a rule value, picked by `kind` (see `valueKind`). */
export function ValueEditor({ field, kind, value, onChange, label, dateModes = ['day'] }: Props) {
  const names = useNames()
  const { data: filters = [] } = useSavedFilters()
  switch (kind) {
    case 'none': return null
    case 'id': return <IdPicker field={field} label={label} value={(value as string) ?? null} onChange={onChange} />
    case 'ids': {
      const ids = (value as string[]) ?? []
      return (
        <Tokens values={ids} name={(id) => names(field as 'payee', id)} onChange={onChange}>
          {/* remounts after each pick so the box empties; refocused so several can be added in a row */}
          <IdPicker key={ids.length} autoFocus={ids.length > 0 && document.activeElement?.tagName === 'INPUT'} field={field} label={label} placeholder="Add another" value={null} onChange={(id) => id && !ids.includes(id) && onChange([...ids, id])} />
        </Tokens>
      )
    }
    case 'text': return <TextField aria-label={label} value={(value as string) ?? ''} onChange={onChange} />
    case 'texts': {
      const texts = (value as string[]) ?? []
      return <Tokens values={texts} name={(t) => t} onChange={onChange}><TextAdder label={label} onAdd={(t) => !texts.includes(t) && onChange([...texts, t])} /></Tokens>
    }
    case 'amount': return <MoneyField label={label} value={value as number} onChange={onChange} />
    case 'between': {
      const range = (value as { num1: number; num2: number }) ?? { num1: 0, num2: 0 }
      return (
        <div className={styles.inline}>
          <MoneyField label={`${label}, from`} value={range.num1} onChange={(num1) => onChange({ ...range, num1 })} />
          <span className={styles.joiner}>and</span>
          <MoneyField label={`${label}, to`} value={range.num2} onChange={(num2) => onChange({ ...range, num2 })} />
        </div>
      )
    }
    case 'bool': return <Select aria-label={label} items={[{ id: 'yes', label: 'yes' }, { id: 'no', label: 'no' }]} value={value ? 'yes' : 'no'} onChange={(v) => onChange(v === 'yes')} />
    case 'date': return <DateValue label={label} modes={dateModes} value={value as string} onChange={onChange} />
    case 'saved': return <Select aria-label={label} placeholder="Choose a saved filter" items={filters.map((f) => ({ id: f.id, label: f.name }))} value={(value as string) ?? null} onChange={onChange} />
  }
}
