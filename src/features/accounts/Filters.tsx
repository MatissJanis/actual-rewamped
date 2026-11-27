import { useState } from 'react'
import type { FormEvent } from 'react'
import type { RuleConditionEntity, RuleConditionOp, TransactionFilterEntity } from '@actual-app/core/types/models'
import { mutate, useAccounts, useCategories, usePayees } from '../../data'
import { date as formatDate, money, monthYear } from '../../format'
import { Button, Icon, Popover, PopoverTrigger, TextField, toast } from '../../ui'
import { ConditionsEditor } from '../rules/ConditionsEditor'
import { FILTER_FIELDS } from '../rules/meta'
import styles from './Filters.module.css'
import { useSavedFilters } from './queries'

export type FilterProps = {
  conditions: RuleConditionEntity[]
  conditionsOp: 'and' | 'or'
  onChange: (conditions: RuleConditionEntity[], conditionsOp: 'and' | 'or') => void
  /** The editor popover, controlled, so a chip can open it. */
  isOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

/** Saved filters. The engine's query returns the raw `conditions_op` column, while its handlers (and the entity type) speak `conditionsOp`. */
function useSaved(): TransactionFilterEntity[] {
  const { data = [] } = useSavedFilters()
  return (data as (TransactionFilterEntity & { conditions_op?: 'and' | 'or' })[]).map((f) => ({ ...f, conditionsOp: f.conditionsOp ?? f.conditions_op ?? 'and' }))
}

type Field = RuleConditionEntity['field']

const fieldLabels: Partial<Record<Field, string>> = {
  date: 'Date', account: 'Account', payee: 'Payee', category: 'Category', category_group: 'Category group', notes: 'Notes', amount: 'Amount',
  cleared: 'Cleared', reconciled: 'Reconciled', transfer: 'Transfer', imported_payee: 'Imported payee', saved: 'Saved filter',
}
const opLabels: Partial<Record<RuleConditionOp, string>> = {
  is: 'is', isNot: 'is not', contains: 'contains', doesNotContain: 'does not contain', matches: 'matches pattern', isapprox: 'is about',
  gt: 'is greater than', gte: 'is at least', lt: 'is less than', lte: 'is at most', isbetween: 'is between', oneOf: 'is one of', notOneOf: 'is not one of',
  hasTags: 'has all tags', hasAnyTag: 'has any tag', onBudget: 'is on budget', offBudget: 'is off budget',
}
const dateOpLabels: Partial<Record<RuleConditionOp, string>> = { gt: 'is after', gte: 'is on or after', lt: 'is before', lte: 'is on or before' }
const opLabel = (field: Field, op: RuleConditionOp) => (field === 'date' && dateOpLabels[op]) || opLabels[op] || op

const taken = (saved: TransactionFilterEntity[], name: string) => saved.some((f) => f.name === name)

function SavedRow({ filter, saved, onApply }: { filter: TransactionFilterEntity; saved: TransactionFilterEntity[]; onApply: () => void }) {
  const [name, setName] = useState<string | null>(null) // non-null while renaming
  async function rename() {
    const next = name?.trim()
    setName(null)
    if (!next || next === filter.name) return
    if (taken(saved, next)) return toast(`There is already a filter named “${next}”`, { tone: 'error' })
    await mutate('filter-update', { state: { ...filter, name: next }, filters: saved }).catch(() => {})
  }
  if (name !== null) {
    return (
      <form className={styles.saved} onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void rename() }}>
        <TextField aria-label={`New name for ${filter.name}`} autoFocus value={name} onChange={setName} onBlur={() => void rename()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setName(null) } }} />
      </form>
    )
  }
  return (
    <div className={styles.saved}>
      <button type="button" className={styles.apply} onClick={onApply}>{filter.name}</button>
      <Button variant="quiet" size="sm" iconOnly aria-label={`Rename ${filter.name}`} onPress={() => setName(filter.name)}><Icon name="edit" size={15} /></Button>
      <Button variant="quiet" size="sm" iconOnly aria-label={`Delete ${filter.name}`} onPress={() => void mutate('filter-delete', filter.id).catch(() => {})}><Icon name="trash" size={15} /></Button>
    </div>
  )
}

function SaveCurrent({ conditions, conditionsOp, saved }: { conditions: RuleConditionEntity[]; conditionsOp: 'and' | 'or'; saved: TransactionFilterEntity[] }) {
  const [name, setName] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (!name.trim()) return
    if (taken(saved, name.trim())) return toast(`There is already a filter named “${name.trim()}”`, { tone: 'error' })
    // The engine also rejects a set of conditions that is already saved; `mutate` reports that.
    await mutate('filter-create', { state: { name: name.trim(), conditions, conditionsOp }, filters: saved }).then(() => { toast(`Saved “${name.trim()}”`); setName('') }, () => {})
  }
  return (
    <form className={styles.saved} onSubmit={(e) => void save(e)}>
      <TextField aria-label="Name for the current filters" placeholder="Save current filters as" value={name} onChange={setName} />
      <Button type="submit" size="sm" isDisabled={!name.trim()}>Save</Button>
    </form>
  )
}

/**
 * Toolbar button: opens the filter editor (the rules feature's conditions editor: every field and operator, one-of, between,
 * the all / any switch) with the saved filters underneath. Edits apply as you make them.
 */
export function FilterButton({ conditions, conditionsOp, onChange, isOpen, onOpenChange }: FilterProps) {
  const saved = useSaved()
  return (
    <PopoverTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <Button><Icon name="filter" size={16} />Filter{conditions.length > 0 && <span className={styles.count}>{conditions.length}</span>}</Button>
      <Popover aria-label="Filters" placement="bottom start" className={styles.popover}>
        {(close) => (
          <div className={styles.panel}>
            <ConditionsEditor value={conditions} onChange={(next) => onChange(next, conditionsOp)} fields={FILTER_FIELDS} op={conditions.length > 1 ? conditionsOp : undefined} onOpChange={(op) => onChange(conditions, op)} />
            {(saved.length > 0 || conditions.length > 0) && (
              <section className={styles.section} aria-label="Saved filters">
                <h3 className={styles.heading}>Saved filters</h3>
                {saved.map((f) => (
                  <SavedRow key={f.id} filter={f} saved={saved} onApply={() => { onChange(f.conditions, f.conditionsOp); close() }} />
                ))}
                {conditions.length > 0 && <SaveCurrent conditions={conditions} conditionsOp={conditionsOp} saved={saved} />}
              </section>
            )}
          </div>
        )}
      </Popover>
    </PopoverTrigger>
  )
}

type Names = Record<'account' | 'payee' | 'category' | 'category_group' | 'saved', Map<string, string>>

function useNames(): Names {
  const { data: accounts = [] } = useAccounts()
  const { data: payees = [] } = usePayees()
  const { data: categories } = useCategories()
  const saved = useSaved()
  const byId = (list: { id: string; name: string }[]) => new Map(list.map((x) => [x.id, x.name]))
  return {
    account: byId(accounts),
    payee: new Map(payees.map((p) => [p.id, p.transfer_acct ? `Transfer: ${accounts.find((a) => a.id === p.transfer_acct)?.name ?? p.name}` : p.name])),
    category: byId(categories?.list ?? []),
    category_group: byId(categories?.grouped ?? []),
    saved: byId(saved),
  }
}

const dayText = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v) : /^\d{4}-\d{2}$/.test(v) ? monthYear(v) : v)

function valueText(c: RuleConditionEntity, names: Names): string {
  const one = (v: unknown): string => {
    if (v == null || v === '') return 'nothing'
    if (c.field === 'amount' && typeof v === 'number') return money(v)
    if (c.op === 'isbetween') { const { num1, num2 } = v as { num1: number; num2: number }; return `${money(num1)} and ${money(num2)}` }
    if (c.field === 'date') return typeof v === 'string' ? dayText(v) : 'a repeating date'
    if (typeof v === 'boolean') return v ? 'yes' : 'no'
    if (c.field in names && (c.op === 'is' || c.op === 'isNot' || c.op === 'oneOf' || c.op === 'notOneOf')) return names[c.field as keyof Names].get(String(v)) ?? 'something deleted'
    return typeof v === 'object' ? JSON.stringify(v) : String(v)
  }
  return Array.isArray(c.value) ? c.value.map(one).join(', ') || 'nothing' : one(c.value)
}

/** A condition in words, as `[what, how, value]`: "Category", "is", "Groceries". */
function describe(c: RuleConditionEntity, names: Names): [string, string, string] {
  const field = (c.field === 'amount' && (c.options?.inflow ? 'Money in' : c.options?.outflow ? 'Money out' : null)) || fieldLabels[c.field] || c.field
  if (c.customName) return [c.customName, '', '']
  if (c.op === 'onBudget' || c.op === 'offBudget') return [field, opLabel(c.field, c.op), '']
  if (typeof c.value === 'boolean' && c.op === 'is') return [c.value ? field : `Not ${field.toLowerCase()}`, '', '']
  if (c.field === 'notes' && (c.op === 'hasTags' || c.op === 'hasAnyTag')) return [c.op === 'hasTags' ? 'Tagged' : 'Tagged any of', '', String(c.value)]
  if (c.field === 'date' && typeof c.value === 'string' && c.value.length < 10 && c.op === 'is') return [c.value.length === 7 ? 'Month' : 'Year', 'is', valueText(c, names)]
  return [field, opLabel(c.field, c.op), valueText(c, names)]
}

/** The active filters as removable chips, with the all / any switch. Renders nothing when there are none. */
export function FilterChips({ conditions, conditionsOp, onChange, onOpenChange }: FilterProps) {
  const names = useNames()
  if (!conditions.length) return null
  return (
    <div className={styles.chips} role="group" aria-label="Active filters">
      {conditions.length > 1 && (
        <Button size="sm" variant="quiet" aria-label={`Matching ${conditionsOp === 'and' ? 'all' : 'any'} of the filters. Switch`} onPress={() => onChange(conditions, conditionsOp === 'and' ? 'or' : 'and')}>
          Match {conditionsOp === 'and' ? 'all' : 'any'}
        </Button>
      )}
      {conditions.map((c, i) => {
        const [what, how, value] = describe(c, names)
        const text = [what, how, value].filter(Boolean).join(' ')
        return (
          <span key={i} className={styles.chip}>
            <button type="button" className={styles.chipText} aria-label={`Edit filter: ${text}`} onClick={() => onOpenChange?.(true)}>{what}{how && <span className={styles.how}> {how}</span>}{value && <> <span data-money={c.field === 'amount' ? '' : undefined}>{value}</span></>}</button>
            <button type="button" className={styles.remove} aria-label={`Remove filter: ${text}`} onClick={() => onChange(conditions.filter((_, j) => j !== i), conditionsOp)}><Icon name="close" size={12} /></button>
          </span>
        )
      })}
      {conditions.length > 1 && <Button size="sm" variant="quiet" onPress={() => onChange([], 'and')}>Clear all</Button>}
    </div>
  )
}
