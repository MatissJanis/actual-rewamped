import { currentDay } from '@actual-app/core/shared/months'
import { FIELD_TYPES, getValidOps } from '@actual-app/core/shared/rules'
import type { FieldValueTypes, RecurConfig, RuleActionEntity, RuleConditionEntity, RuleConditionOp } from '@actual-app/core/types/models'
import { date, money, monthYear } from '../../format'
import { describeRecurrence } from '../schedules/words'

// Field and operator metadata comes from Actual (`shared/rules`); this file only adds the words and the
// mapping from a field + operator to the kind of value editor it needs.

export type Field = keyof FieldValueTypes
/** A field as offered in the menu: Actual stores inflow / outflow as `amount` plus an option. */
export type FieldKey = Field | 'amount-inflow' | 'amount-outflow'
export type Condition = RuleConditionEntity
export type Action = RuleActionEntity

/** What a rule can test: the fields the engine evaluates against a transaction as it comes in. */
export const RULE_FIELDS: FieldKey[] = ['imported_payee', 'payee', 'account', 'category', 'date', 'notes', 'amount', 'amount-inflow', 'amount-outflow', 'cleared', 'reconciled']
/** What a transaction filter can test: everything a rule can, plus the fields only queries understand. */
export const FILTER_FIELDS: FieldKey[] = [...RULE_FIELDS, 'category_group', 'transfer', 'saved']
/** What a "set" action can write. Split parts cannot move account, date, amount or cleared state. */
export const ACTION_FIELDS: Field[] = ['category', 'payee', 'payee_name', 'notes', 'cleared', 'account', 'date', 'amount']
export const SPLIT_ACTION_FIELDS: Field[] = ['category', 'payee', 'payee_name', 'notes']

export const FIELD_LABELS: Record<FieldKey, string> = {
  imported_payee: 'imported payee', payee: 'payee', payee_name: 'payee name', account: 'account', category: 'category', category_group: 'category group',
  date: 'date', notes: 'notes', amount: 'amount', 'amount-inflow': 'amount (inflow)', 'amount-outflow': 'amount (outflow)',
  cleared: 'cleared', reconciled: 'reconciled', saved: 'saved filter', transfer: 'transfer', parent: 'split',
}

const OP_LABELS: Record<RuleConditionOp, string> = {
  is: 'is', isNot: 'is not', oneOf: 'is one of', notOneOf: 'is not one of', contains: 'contains', doesNotContain: 'does not contain', matches: 'matches regex',
  isapprox: 'is approximately', isbetween: 'is between', gt: 'is greater than', gte: 'is at least', lt: 'is less than', lte: 'is at most',
  hasTags: 'has all tags', hasAnyTag: 'has any tag', onBudget: 'is on budget', offBudget: 'is off budget',
}
const DATE_OPS: Partial<Record<RuleConditionOp, string>> = { gt: 'is after', gte: 'is on or after', lt: 'is before', lte: 'is on or before' }
export const opLabel = (field: Field, op: RuleConditionOp) => (field === 'date' && DATE_OPS[op]) || OP_LABELS[op] || op

export const fieldKey = (c: Condition): FieldKey => (c.field === 'amount' && c.options?.inflow ? 'amount-inflow' : c.field === 'amount' && c.options?.outflow ? 'amount-outflow' : c.field)
export const opsFor = (field: Field) => (field === 'saved' ? (['is'] as RuleConditionOp[]) : getValidOps(field))

/** Which editor a value needs. */
export type ValueKind = 'none' | 'id' | 'ids' | 'text' | 'texts' | 'amount' | 'between' | 'bool' | 'date' | 'saved'

export function valueKind(field: Field, op: RuleConditionOp | 'set'): ValueKind {
  const type = FIELD_TYPES.get(field)
  if (op === 'onBudget' || op === 'offBudget') return 'none'
  if (type === 'saved') return 'saved'
  if (type === 'boolean') return 'bool'
  if (type === 'date') return 'date'
  if (type === 'number') return op === 'isbetween' ? 'between' : 'amount'
  const many = op === 'oneOf' || op === 'notOneOf'
  if (type === 'id' && (op === 'is' || op === 'isNot' || op === 'set' || many)) return many ? 'ids' : 'id'
  return many ? 'texts' : 'text'
}

const emptyValue = (kind: ValueKind): unknown =>
  ({ none: null, id: null, ids: [], text: '', texts: [], amount: 0, between: { num1: 0, num2: 0 }, bool: true, date: currentDay(), saved: null })[kind]

/** A fresh condition on `key` with its first operator and an empty value. */
export function newCondition(key: FieldKey, value?: unknown): Condition {
  const field: Field = key === 'amount-inflow' || key === 'amount-outflow' ? 'amount' : key
  const op = opsFor(field)[0]
  return {
    field, op, type: FIELD_TYPES.get(field), value: value ?? emptyValue(valueKind(field, op)),
    ...(key === 'amount-inflow' ? { options: { inflow: true } } : key === 'amount-outflow' ? { options: { outflow: true } } : null),
  } as Condition
}

/** Change a condition's field: keeps nothing but starts from that field's defaults. */
export const withField = (key: FieldKey) => newCondition(key)

/** Change a condition's operator, keeping the value when the new operator can still use it. */
export function withOp(c: Condition, op: RuleConditionOp): Condition {
  const from = valueKind(c.field, c.op)
  const to = valueKind(c.field, op)
  let value: unknown = c.value
  if (from !== to) {
    if ((from === 'id' && to === 'ids') || (from === 'text' && to === 'texts')) value = c.value ? [c.value] : []
    else if ((from === 'ids' && to === 'id') || (from === 'texts' && to === 'text')) value = (c.value as unknown[])[0] ?? emptyValue(to)
    else if (from === 'amount' && to === 'between') value = { num1: c.value, num2: c.value }
    else if (from === 'between' && to === 'amount') value = (c.value as unknown as { num1: number }).num1
    else value = emptyValue(to)
  }
  // only "is" and "is approximately" understand a repeating date; only "is" understands a whole month or year
  if (to === 'date' && (typeof value !== 'string' ? op !== 'is' && op !== 'isapprox' : value.length !== 10 && op !== 'is')) value = currentDay()
  return { ...c, op, value } as Condition
}

/** A fresh "set field" action. */
export function newSetAction(field: Field, splitIndex?: number): Action {
  const value = field === 'cleared' ? true : field === 'amount' ? 0 : field === 'date' ? currentDay() : field === 'notes' || field === 'payee_name' ? '' : null
  return { op: 'set', field, value, type: FIELD_TYPES.get(field), ...(splitIndex ? { options: { splitIndex } } : null) }
}

export const splitIndexOf = (a: Action) => ('options' in a && a.options?.splitIndex) || 0

// ---- words ----

/** Resolves an id to a name for display. */
export type Names = (kind: 'payee' | 'account' | 'category' | 'category_group' | 'schedule' | 'saved', id: unknown) => string

/** A repeating date in words, phrased by the schedules feature so both read the same. */
export const describeRecur = (r: RecurConfig) => describeRecurrence(r).replace(/^E/, 'e')

export function describeValue(field: Field, value: unknown, names: Names): string {
  if (Array.isArray(value)) return value.length ? value.map((v) => describeValue(field, v, names)).join(', ') : 'nothing'
  const type = FIELD_TYPES.get(field)
  if (type === 'boolean') return value ? 'yes' : 'no'
  if (value == null || value === '') return 'nothing'
  if (type === 'number') {
    if (typeof value === 'object') return `${money((value as { num1: number }).num1)} and ${money((value as { num2: number }).num2)}`
    return money(value as number)
  }
  if (type === 'date') {
    if (typeof value === 'object') return describeRecur(value as RecurConfig)
    const day = value as string
    return day.length === 10 ? date(day) : day.length === 7 ? monthYear(day) : day
  }
  if (type === 'saved') return names('saved', value)
  if (type === 'id') return names(field as 'payee', value)
  return String(value)
}

/** A chip of a rule sentence: quiet lead-in words, then the value that matters. */
export type Part = { lead: string; value?: string; split?: number; danger?: boolean; /** The value is an amount (hidden in privacy mode). */ money?: boolean }

export function describeCondition(c: Condition, names: Names): Part {
  const lead = `${FIELD_LABELS[fieldKey(c)] ?? c.field} ${opLabel(c.field, c.op)}`
  const kind = valueKind(c.field, c.op)
  if (kind === 'none') return { lead }
  // a text match on an id field ("payee contains") holds text, not an id
  const value = kind === 'text' || kind === 'texts' ? (Array.isArray(c.value) ? c.value.join(', ') : String(c.value ?? '')) : describeValue(c.field, c.value, names)
  return { lead, value: value || 'nothing', money: FIELD_TYPES.get(c.field) === 'number' }
}

export function describeAction(a: Action, names: Names): Part {
  const split = splitIndexOf(a) || undefined
  switch (a.op) {
    case 'set': {
      const label = FIELD_LABELS[a.field as Field] ?? a.field
      if (a.options?.template) return { lead: `set ${label} to template`, value: a.options.template, split }
      if (a.options?.formula) return { lead: `set ${label} to formula`, value: a.options.formula, split }
      return { lead: `set ${label} to`, value: FIELD_TYPES.has(a.field as Field) ? describeValue(a.field as Field, a.value, names) : String(a.value), split, money: FIELD_TYPES.get(a.field as Field) === 'number' }
    }
    case 'set-split-amount': {
      const method = a.options?.method
      if (method === 'remainder') return { lead: 'gets', value: 'the remainder', split }
      if (method === 'formula') return { lead: 'gets formula', value: a.options?.formula ?? '', split }
      return { lead: 'gets', value: method === 'fixed-percent' ? `${a.value ?? 0}%` : money(a.value), split, money: method !== 'fixed-percent' }
    }
    case 'link-schedule': return { lead: 'link schedule', value: names('schedule', a.value) }
    case 'prepend-notes': return { lead: 'prepend to notes', value: a.value }
    case 'append-notes': return { lead: 'append to notes', value: a.value }
    case 'delete-transaction': return { lead: 'delete the transaction', danger: true }
  }
}

export const partText = (p: Part) => `${p.lead} ${p.value ?? ''}`

export const STAGES = [
  { id: 'pre', label: 'Pre', hint: 'Runs first' },
  { id: 'default', label: 'Default', hint: 'Most specific first' },
  { id: 'post', label: 'Post', hint: 'Runs last, has the final say' },
] as const
export type StageId = (typeof STAGES)[number]['id']
