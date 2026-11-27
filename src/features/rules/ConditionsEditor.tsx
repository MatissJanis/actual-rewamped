import { getFieldError } from '@actual-app/core/shared/rules'
import { Button, Icon, Menu, MenuItem, MenuTrigger, Select } from '../../ui'
import { useSavedFilters } from './data'
import styles from './editor.module.css'
import { FIELD_LABELS, RULE_FIELDS, fieldKey, newCondition, opLabel, opsFor, valueKind, withField, withOp } from './meta'
import type { Condition, FieldKey } from './meta'
import { Segmented } from './Segmented'
import { ValueEditor } from './ValueEditor'
import type { DateMode } from './ValueEditor'

const MATCH = [{ id: 'and', label: 'All' }, { id: 'or', label: 'Any' }] as const

export type ConditionsEditorProps = {
  /** Actual's rule conditions (`{ field, op, value, options? }[]`), exactly as rules and saved filters store them. */
  value: Condition[]
  onChange: (next: Condition[]) => void
  /**
   * Fields offered when adding or changing a condition. Defaults to `RULE_FIELDS`; pass `FILTER_FIELDS` (or your own subset) for filters and reports.
   * `saved` is a shortcut, not a stored condition: picking a saved filter replaces that row with the filter's conditions.
   */
  fields?: FieldKey[]
  /** Whether all or any conditions must match. Pass both to show the All / Any switch above the list. */
  op?: 'and' | 'or'
  onOpChange?: (op: 'and' | 'or') => void
  /** Per-condition error codes, by index, as returned by the engine's `rule-validate` (`error.conditionErrors`). */
  errors?: (string | null)[] | null
  /** Shows the conditions but locks them (a schedule owns its rule's conditions). */
  isReadOnly?: boolean
}

/**
 * Edits a list of Actual rule conditions: field, operator and the right value control for each.
 * Controlled; it never talks to the engine except to list payees, accounts, categories and saved filters for the pickers.
 */
export function ConditionsEditor({ value, onChange, fields = RULE_FIELDS, op, onOpChange, errors, isReadOnly }: ConditionsEditorProps) {
  const { data: savedFilters = [] } = useSavedFilters()
  const replace = (i: number, c: Condition) => onChange(value.map((x, j) => (j === i ? c : x)))
  // The engine has no "saved filter" condition: as in Actual, choosing one drops that filter's own conditions in at this spot.
  const setValue = (i: number, c: Condition, v: unknown) => {
    const saved = c.field === 'saved' ? savedFilters.find((f) => f.id === v) : undefined
    if (saved) onChange([...value.slice(0, i), ...saved.conditions, ...value.slice(i + 1)])
    else replace(i, { ...c, value: v } as Condition)
  }
  const fieldItems = (current: FieldKey) => (fields.includes(current) ? fields : [...fields, current]).map((id) => ({ id, label: FIELD_LABELS[id] }))

  return (
    <div className={styles.list} inert={isReadOnly || undefined} data-readonly={isReadOnly || undefined}>
      {op && onOpChange && (
        <div className={styles.match}>
          <Segmented aria-label="Match" items={MATCH} value={op} onChange={onOpChange} />
          <span>of these must be true</span>
        </div>
      )}
      {value.map((c, i) => {
        const key = fieldKey(c)
        const label = FIELD_LABELS[key]
        const dateModes: DateMode[] = c.op === 'is' ? ['day', 'month', 'year', 'recur'] : c.op === 'isapprox' ? ['day', 'recur'] : ['day']
        return (
          <div key={i} className={styles.item}>
            <div className={styles.row}>
              <Select aria-label="Field" items={fieldItems(key)} value={key} onChange={(k) => replace(i, withField(k))} />
              <Select aria-label={`Operator for ${label}`} items={opsFor(c.field).map((id) => ({ id, label: opLabel(c.field, id) }))} value={c.op} onChange={(o) => replace(i, withOp(c, o))} />
              <div className={styles.value}>
                <ValueEditor field={c.field} kind={valueKind(c.field, c.op)} value={c.value} label={`Value for ${label}`} dateModes={dateModes} onChange={(v) => setValue(i, c, v)} />
              </div>
              <Button variant="quiet" iconOnly aria-label={`Remove ${label} condition`} onPress={() => onChange(value.filter((_, j) => j !== i))}><Icon name="close" size={16} /></Button>
            </div>
            {errors?.[i] && <p className={styles.error}>{getFieldError(errors[i])}</p>}
          </div>
        )
      })}
      {!isReadOnly && (
        <MenuTrigger>
          <Button size="sm" className={styles.add}><Icon name="plus" size={14} />Add condition</Button>
          <Menu onAction={(k) => onChange([...value, newCondition(k as FieldKey)])}>
            {fields.map((id) => <MenuItem key={id} id={id}>{FIELD_LABELS[id]}</MenuItem>)}
          </Menu>
        </MenuTrigger>
      )}
    </div>
  )
}
