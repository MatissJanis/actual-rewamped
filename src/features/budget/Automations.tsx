import { useState } from 'react'
import type { ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { q } from '@actual-app/core/shared/query'
import type { Template } from '@actual-app/core/types/models/templates'
import { send } from '../../engine'
import { mutate } from '../../data'
import { money, monthName, months } from '../../format'
import { Button, Checkbox, DateInput, Dialog, DialogActions, Icon, MonthPicker, Select, TextField, toast } from '../../ui'
import { run, templateToast } from './data'
import type { Category, View } from './data'
import styles from './Automations.module.css'

type Kind = 'simple' | 'periodic' | 'by' | 'percentage' | 'schedule' | 'average' | 'copy' | 'remainder' | 'limit' | 'refill' | 'goal'
const kinds: { id: Kind; label: string }[] = [
  { id: 'simple', label: 'A fixed amount each month' },
  { id: 'periodic', label: 'An amount on a repeating rhythm' },
  { id: 'by', label: 'Save up by a date' },
  { id: 'percentage', label: 'A share of income' },
  { id: 'schedule', label: 'Cover a schedule' },
  { id: 'average', label: 'Average of recent months' },
  { id: 'copy', label: 'Copy an earlier month' },
  { id: 'remainder', label: 'A share of what is left' },
  { id: 'limit', label: 'Cap the balance' },
  { id: 'refill', label: 'Refill up to the cap' },
  { id: 'goal', label: 'Balance goal' },
]

/** A fresh automation of each kind. Amounts in templates are in currency units, not cents. */
function blank(kind: Kind, month: string): Template {
  const base = { directive: 'template', priority: 0 } as const
  switch (kind) {
    case 'simple': return { ...base, type: 'simple', monthly: 0 }
    case 'periodic': return { ...base, type: 'periodic', amount: 0, period: { period: 'week', amount: 1 }, starting: months.currentDay() }
    case 'by': return { ...base, type: 'by', amount: 0, month: months.addMonths(month, 6) }
    case 'percentage': return { ...base, type: 'percentage', percent: 10, previous: false, category: 'all income' }
    case 'schedule': return { ...base, type: 'schedule', name: '' }
    case 'average': return { ...base, type: 'average', numMonths: 3 }
    case 'copy': return { ...base, type: 'copy', lookBack: 1 }
    case 'remainder': return { type: 'remainder', directive: 'template', priority: null, weight: 1 }
    case 'limit': return { type: 'limit', directive: 'template', priority: null, amount: 0, hold: false, period: 'monthly' }
    case 'refill': return { ...base, type: 'refill' }
    case 'goal': return { type: 'goal', directive: 'goal', amount: 0 }
  }
}

function Num({ label, value, onChange, wide }: { label: string; value: number | undefined; onChange: (n: number) => void; wide?: boolean }) {
  return <TextField label={label} type="number" value={String(value ?? 0)} onChange={(t) => onChange(Number(t) || 0)} className={wide ? styles.amount : styles.num} />
}

/** The fields of one automation. `set` merges a change into it. */
function Fields({ t, set, view, schedules }: { t: Template; set: (patch: object) => void; view: View; schedules: string[] }): ReactNode {
  switch (t.type) {
    case 'simple':
      return <Num wide label="Amount" value={t.monthly} onChange={(monthly) => set({ monthly })} />
    case 'periodic':
      return (
        <>
          <Num wide label="Amount" value={t.amount} onChange={(amount) => set({ amount })} />
          <Num label="Every" value={t.period.amount} onChange={(amount) => set({ period: { ...t.period, amount: Math.max(1, Math.round(amount)) } })} />
          <Select aria-label="Period" value={t.period.period} onChange={(period) => set({ period: { ...t.period, period } })} items={[{ id: 'day', label: 'days' }, { id: 'week', label: 'weeks' }, { id: 'month', label: 'months' }, { id: 'year', label: 'years' }]} />
          <DateInput label="Starting" value={t.starting || null} onChange={(starting) => starting && set({ starting })} />
        </>
      )
    case 'by':
      return (
        <>
          <Num wide label="Amount" value={t.amount} onChange={(amount) => set({ amount })} />
          <MonthPicker aria-label="Needed by" value={t.month} onChange={(month) => set({ month })} />
          <Checkbox isSelected={!!t.annual} onChange={(annual) => set({ annual, repeat: undefined })}>Again every year</Checkbox>
        </>
      )
    case 'percentage':
      return (
        <>
          <Num label="Percent" value={t.percent} onChange={(percent) => set({ percent })} />
          <Select
            label="Of"
            value={t.category}
            onChange={(category) => set({ category })}
            items={[{ id: 'all income', label: 'All income' }, { id: 'available funds', label: 'Available funds' }, ...view.groups.filter((g) => g.is_income).flatMap((g) => (g.categories ?? []).map((c) => ({ id: c.id, label: c.name })))]}
          />
          <Checkbox isSelected={t.previous} onChange={(previous) => set({ previous })}>Use last month's income</Checkbox>
        </>
      )
    case 'schedule':
      return (
        <>
          <Select label="Schedule" placeholder={schedules.length ? 'Pick a schedule' : 'No named schedules yet'} value={t.name || null} onChange={(name) => set({ name, scheduleId: undefined })} items={schedules.map((name) => ({ id: name, label: name }))} />
          <Checkbox isSelected={!!t.full} onChange={(full) => set({ full })}>Budget it all in the month it is due</Checkbox>
        </>
      )
    case 'average':
      return <Num label="Months" value={t.numMonths} onChange={(n) => set({ numMonths: Math.max(1, Math.round(n)) })} />
    case 'copy':
      return <Num label="Months back" value={t.lookBack} onChange={(n) => set({ lookBack: Math.max(1, Math.round(n)) })} />
    case 'remainder':
      return <Num label="Weight" value={t.weight} onChange={(weight) => set({ weight })} />
    case 'limit':
      return (
        <>
          <Num wide label="Up to" value={t.amount} onChange={(amount) => set({ amount })} />
          <Select aria-label="Cap period" value={t.period} onChange={(period) => set({ period, start: period === 'weekly' ? (t.start ?? months.currentDay()) : undefined })} items={[{ id: 'monthly', label: 'per month' }, { id: 'weekly', label: 'per week' }, { id: 'daily', label: 'per day' }]} />
          {t.period === 'weekly' && <DateInput label="Weeks start" value={t.start ?? null} onChange={(start) => start && set({ start })} />}
          <Checkbox isSelected={t.hold} onChange={(hold) => set({ hold })}>Keep what is already above the cap</Checkbox>
        </>
      )
    case 'refill':
      return <p className={styles.kept}>Tops the balance back up to this category's cap. Add a "Cap the balance" automation with it.</p>
    case 'goal':
      return <Num wide label="Balance to reach" value={t.amount} onChange={(amount) => set({ amount })} />
    default:
      // kinds this editor does not build (written as #template notes): kept untouched
      return <p className={styles.kept}>{t.type === 'error' ? `Could not be read: ${t.line}` : `A "${t.type}" template. It is kept as it is.`}</p>
  }
}

/** Build a category's budget templates with form fields instead of `#template` notes. Saved as Actual's UI-made automations. */
export function Automations({ view, category: c, onClose }: { view: View; category: Category; onClose: () => void }) {
  const [month] = view.months
  const { data: saved } = useQuery({ queryKey: ['automations', c.id], queryFn: async () => (await send('budget/get-category-automations', c.id))[c.id] ?? [] })
  const { data: schedules = [] } = useQuery({
    queryKey: ['schedule-names'],
    queryFn: async () => ((await send('query', q('schedules').select(['name']).serialize())) as { data: { name: string | null }[] }).data.flatMap((s) => (s.name ? [s.name] : [])),
  })
  const [draft, setDraft] = useState<Template[] | null>(null)
  const rules = draft ?? saved ?? []
  // what these automations would budget this month; incomplete ones simply have no preview yet
  const { data: preview } = useQuery({
    queryKey: ['automation-preview', c.id, month, JSON.stringify(rules)],
    queryFn: () => send('budget/dry-run-category-template', { month, categoryId: c.id, templates: rules }).catch(() => null),
    enabled: rules.length > 0,
    placeholderData: keepPreviousData,
  })
  const fromNotes = c.template_settings?.source !== 'ui' && (saved?.length ?? 0) > 0

  const change = (i: number, next: Template | null) => setDraft(next ? rules.map((t, j) => (j === i ? next : t)) : rules.filter((_, j) => j !== i))
  const save = async (apply: boolean) => {
    await mutate('budget/set-category-automations', { categoriesWithTemplates: [{ id: c.id, templates: rules }], source: 'ui' })
    if (apply) templateToast(await mutate('budget/apply-single-template', { month, category: c.id }))
    else toast(`Automations saved for ${c.name}`)
    onClose()
  }

  return (
    <Dialog title={`Automations for ${c.name}`} width={720} isOpen onOpenChange={(open) => !open && onClose()}>
      <div className={styles.body}>
        <p className={styles.intro}>
          Automations fill in this category's budget when you apply templates. Lower priority numbers are funded first.
          {fromNotes && ' These came from #template lines in the note; saving here takes over from the note.'}
        </p>
        {!saved && <p className={styles.kept}>Loading…</p>}
        {saved && rules.length === 0 && <p className={styles.kept}>No automations yet.</p>}
        {rules.map((t, i) => (
          <div key={i} className={styles.rule}>
            <div className={styles.ruleHead}>
              <Select aria-label="Kind of automation" className={styles.kind} value={kinds.some((k) => k.id === t.type) ? (t.type as Kind) : null} placeholder={t.type} onChange={(kind) => change(i, blank(kind, month))} items={kinds} />
              {preview?.perTemplate[i] != null && t.directive === 'template' && <span className={styles.preview} data-money="">{money(preview.perTemplate[i])} in {monthName(month)}</span>}
              <Button variant="quiet" size="sm" iconOnly aria-label="Remove this automation" onPress={() => change(i, null)}><Icon name="trash" size={16} /></Button>
            </div>
            <div className={styles.fields}>
              <Fields t={t} view={view} schedules={schedules} set={(patch) => change(i, { ...t, ...patch } as Template)} />
              {'priority' in t && typeof t.priority === 'number' && <Num label="Priority" value={t.priority} onChange={(n) => change(i, { ...t, priority: Math.max(0, Math.round(n)) } as Template)} />}
            </div>
          </div>
        ))}
        <Button size="sm" onPress={() => setDraft([...rules, blank('simple', month)])}><Icon name="plus" size={16} />Add automation</Button>
      </div>
      <DialogActions>
        {preview && rules.length > 0 && <span className={styles.total}>Would budget <b data-money="">{money(preview.budgeted)}</b> in {monthName(month)}</span>}
        <Button onPress={onClose}>Cancel</Button>
        <Button isDisabled={!saved} onPress={() => run(save(false))}>Save</Button>
        <Button variant="accent" isDisabled={!saved} onPress={() => run(save(true))}>Save and apply to {monthName(month)}</Button>
      </DialogActions>
    </Dialog>
  )
}
