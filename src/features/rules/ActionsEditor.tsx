import { FIELD_TYPES, getFieldError } from '@actual-app/core/shared/rules'
import type { SetSplitAmountRuleActionEntity } from '@actual-app/core/types/models'
import { Button, Icon, Link, Menu, MenuItem, MenuTrigger, Select, TextField, cx } from '../../ui'
import { useFeatureFlag } from '../../data'
import { useNames } from './data'
import styles from './editor.module.css'
import { ACTION_FIELDS, FIELD_LABELS, SPLIT_ACTION_FIELDS, newSetAction, splitIndexOf, valueKind } from './meta'
import type { Action, Field } from './meta'
import { MoneyField, NumberField, ValueEditor } from './ValueEditor'

const OPS = [
  { id: 'set', label: 'set' },
  { id: 'prepend-notes', label: 'prepend to notes' },
  { id: 'append-notes', label: 'append to notes' },
  { id: 'delete-transaction', label: 'delete the transaction' },
] as const
const METHODS = [
  { id: 'fixed-amount', label: 'a fixed amount' },
  { id: 'fixed-percent', label: 'a percentage' },
  { id: 'remainder', label: 'an equal share of the rest' },
] as const
const FORMULA_METHOD = { id: 'formula', label: 'a formula' } as const
type Method = (typeof METHODS)[number]['id'] | 'formula'
const MODES = [{ id: 'value', label: 'A plain value' }, { id: 'template', label: 'A template' }, { id: 'formula', label: 'A formula' }] as const

const splitAmount = (splitIndex: number, method: Method = 'remainder', value: number | null = null, formula?: string): Action => ({ op: 'set-split-amount', value, options: { splitIndex, method, ...(method === 'formula' ? { formula: formula ?? '=' } : null) } })
const fieldItems = (fields: Field[], current: string) => (fields.includes(current as Field) ? fields : [...fields, current as Field]).map((id) => ({ id, label: FIELD_LABELS[id] ?? id }))

type Props = {
  value: Action[]
  onChange: (next: Action[]) => void
  /** Per-action error codes, by index, from the engine's `rule-validate` (`error.actionErrors`). */
  errors?: (string | null)[] | null
}

/** Edits a rule's actions, including splitting the transaction into parts that each get their own amount and fields. */
export function ActionsEditor({ value, onChange, errors }: Props) {
  const names = useNames()
  // both are experimental in Actual; anything a rule already uses stays editable with the flag off
  const templating = useFeatureFlag('actionTemplating')
  const formulas = useFeatureFlag('formulaMode')
  const indexed = value.map((a, i) => ({ a, i }))
  const splits = [...new Set(value.map(splitIndexOf).filter(Boolean))].sort((x, y) => x - y)
  const replace = (i: number, a: Action) => onChange(value.map((x, j) => (j === i ? a : x)))
  const remove = (i: number) => onChange(value.filter((_, j) => j !== i))

  function removeSplit(n: number) {
    onChange(
      value
        .filter((a) => splitIndexOf(a) !== n)
        .map((a) => (splitIndexOf(a) > n && 'options' in a && a.options ? ({ ...a, options: { ...a.options, splitIndex: splitIndexOf(a) - 1 } } as Action) : a)),
    )
  }
  const addSplit = () => {
    const next = (splits.at(-1) ?? 0) + 1
    const part = (n: number) => [splitAmount(n), newSetAction('category', n)]
    onChange([...value, ...part(next), ...(splits.length ? [] : part(next + 1))]) // a first split makes two parts; one part is not a split
  }

  function row({ a, i }: { a: Action; i: number }, inSplit: boolean) {
    if (a.op === 'set-split-amount') return null
    const error = errors?.[i] && <p className={styles.error}>{getFieldError(errors[i])}</p>
    if (a.op === 'link-schedule') {
      return (
        <div key={i} className={styles.item}>
          <div className={styles.linked}><Icon name="schedules" size={16} />Linked to the schedule <Link to={`/schedules?id=${a.value}`}>{names('schedule', a.value)}</Link></div>
          {error}
        </div>
      )
    }
    const set = a.op === 'set' ? a : null
    const { template, formula } = set?.options ?? {}
    const mode = formula !== undefined ? 'formula' : template !== undefined ? 'template' : 'value'
    const modes = set ? MODES.filter((m) => m.id === 'value' || m.id === mode || (m.id === 'template' ? templating : formulas && FIELD_TYPES.get(set.field as Field) !== 'id')) : []
    // template and formula live in the action's options; the engine prefers a formula, then a template, then the value
    const setOptions = (patch: { template?: string; formula?: string }) => {
      const { template: _t, formula: _f, ...rest } = set?.options ?? {}
      replace(i, { ...set, options: { ...rest, ...patch } } as Action)
    }
    return (
      <div key={i} className={styles.item}>
        <div className={styles.row}>
          {inSplit ? <span className={styles.static}>set</span> : (
            <Select aria-label="Action" items={[...OPS]} value={a.op} onChange={(op) => op !== a.op && replace(i, op === 'set' ? newSetAction('category') : { op, value: '' })} />
          )}
          {set && <Select aria-label="Field to set" items={fieldItems(inSplit ? SPLIT_ACTION_FIELDS : ACTION_FIELDS, set.field)} value={set.field as Field} onChange={(f) => replace(i, newSetAction(f, splitIndexOf(a)))} />}
          <div className={styles.value}>
            {set ? (
              mode === 'template' ? <TextField aria-label={`Template for ${set.field}`} placeholder="{{ regex imported_payee 'find' 'replace' }}" value={template} onChange={(t) => setOptions({ template: t })} className={styles.mono} />
                : mode === 'formula' ? <TextField aria-label={`Formula for ${set.field}`} placeholder="=amount * 0.5" value={formula} onChange={(f) => setOptions({ formula: f })} className={styles.mono} />
                : <ValueEditor field={set.field as Field} kind={valueKind(set.field as Field, 'set')} value={set.value} label={`Value for ${set.field}`} onChange={(v) => replace(i, { ...set, value: v })} />
            ) : a.op !== 'delete-transaction' ? (
              <TextField aria-label="Text to add" value={String(a.value ?? '')} onChange={(v) => replace(i, { ...a, value: v } as Action)} />
            ) : null}
          </div>
          {modes.length > 1 && (
            <MenuTrigger>
              <Button variant="quiet" iconOnly aria-label={`How ${set!.field} gets its value: ${MODES.find((m) => m.id === mode)!.label}`} aria-pressed={mode !== 'value'} className={styles.toggle}><Icon name="sparkle" size={16} /></Button>
              <Menu placement="bottom end" onAction={(m) => m !== mode && setOptions(m === 'template' ? { template: typeof set!.value === 'string' ? set!.value : '' } : m === 'formula' ? { formula: '=' } : {})}>
                {modes.map((m) => <MenuItem key={m.id} id={m.id} hint={m.id === mode ? 'Current' : undefined}>{m.label}</MenuItem>)}
              </Menu>
            </MenuTrigger>
          )}
          <Button variant="quiet" iconOnly aria-label="Remove action" onPress={() => remove(i)}><Icon name="close" size={16} /></Button>
        </div>
        {error}
      </div>
    )
  }

  const addButton = (n: number) => <Button size="sm" className={styles.add} onPress={() => onChange([...value, newSetAction(n ? 'notes' : 'category', n)])}><Icon name="plus" size={14} />Add action</Button>

  return (
    <div className={styles.list}>
      {splits.length > 0 && <h4 className={styles.partTitle}>The whole transaction</h4>}
      {indexed.filter((x) => !splitIndexOf(x.a)).map((x) => row(x, false))}
      <div className={styles.adds}>
        {addButton(0)}
        {!splits.length && <Button size="sm" className={styles.add} onPress={addSplit}><Icon name="transfer" size={14} />Split into parts</Button>}
      </div>

      {splits.map((n) => {
        const mine = indexed.filter((x) => splitIndexOf(x.a) === n)
        const amount = mine.find((x) => x.a.op === 'set-split-amount') as { a: SetSplitAmountRuleActionEntity; i: number } | undefined
        const method = (amount?.a.options?.method ?? 'remainder') as Method
        const setAmount = (m: Method, v: number | null, f?: string) => (amount ? replace(amount.i, splitAmount(n, m, v, f)) : onChange([...value, splitAmount(n, m, v, f)]))
        return (
          <section key={n} className={styles.part} aria-label={`Part ${n}`}>
            <div className={styles.partHead}>
              <h4 className={styles.partTitle}>Part {n}</h4>
              <span className={styles.joiner}>gets</span>
              <Select aria-label={`How part ${n} gets its amount`} items={formulas || method === 'formula' ? [...METHODS, FORMULA_METHOD] : [...METHODS]} value={method} onChange={(m) => setAmount(m, m === 'remainder' || m === 'formula' ? null : m === 'fixed-percent' ? 50 : 0)} />
              {method === 'fixed-amount' && <MoneyField label={`Amount for part ${n}`} value={amount?.a.value ?? 0} onChange={(v) => setAmount(method, v)} />}
              {method === 'fixed-percent' && <><NumberField label={`Percent for part ${n}`} value={amount?.a.value ?? 0} onChange={(v) => setAmount(method, v)} /><span className={styles.joiner}>%</span></>}
              {method === 'formula' && <TextField aria-label={`Formula for part ${n}`} placeholder="=parent_amount * 0.3" value={amount?.a.options?.formula ?? ''} onChange={(f) => setAmount(method, null, f)} className={cx(styles.mono, styles.grow)} />}
              <span className={styles.spacer} />
              <Button variant="quiet" size="sm" onPress={() => removeSplit(n)}><Icon name="trash" size={14} />Remove part</Button>
            </div>
            {amount && errors?.[amount.i] && <p className={styles.error}>{getFieldError(errors[amount.i])}</p>}
            {mine.map((x) => row(x, true))}
            <div className={styles.adds}>{addButton(n)}</div>
          </section>
        )
      })}
      {splits.length > 0 && <div className={styles.adds}><Button size="sm" className={styles.add} onPress={addSplit}><Icon name="plus" size={14} />Add part</Button></div>}
    </div>
  )
}
