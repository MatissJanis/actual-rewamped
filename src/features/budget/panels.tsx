import { useState } from 'react'
import type { ReactNode } from 'react'
import { mutate } from '../../data'
import { Markdown } from '../reports/Markdown'
import { money, parseMoney } from '../../format'
import { Button, Combobox, Icon, Menu, MenuItem, MenuSeparator, MenuTrigger, Popover, PopoverTrigger, Switch, TextField, cx, useBump } from '../../ui'
import type { ComboGroup } from '../../ui'
import { budgetActions, flag, num, run, targets } from './data'
import type { Category, Sheet, View } from './data'
import styles from './panels.module.css'

type MoveProps = {
  /** Label of the amount field. */
  label: string
  /** Suggested amount, cents. */
  amount: number
  /** Where the money goes to or comes from. Leave out for an amount-only form. */
  targets?: ComboGroup[]
  targetLabel?: string
  cta: string
  onSubmit: (amount: number, target: string) => Promise<unknown>
}

/** The one small form behind every "move money" action: an amount, maybe a category, one button. */
export function MoveForm({ label, amount: suggested, targets, targetLabel, cta, onSubmit }: MoveProps) {
  const [text, setText] = useState(money(suggested))
  const [target, setTarget] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const amount = parseMoney(text)
  const ok = amount !== null && amount > 0 && (!targets || target !== null)
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault()
        if (!ok || busy) return
        setBusy(true)
        void onSubmit(amount, target ?? '').catch(() => {}).finally(() => setBusy(false))
      }}
    >
      <TextField label={label} value={text} onChange={setText} inputMode="decimal" autoComplete="off" className={styles.amount} />
      {targets && <Combobox label={targetLabel} placeholder="Category" groups={targets} value={target} onChange={setTarget} className={styles.target} />}
      <Button type="submit" variant="accent" size="sm" isDisabled={!ok} isPending={busy}>{cta}</Button>
    </form>
  )
}

/** A label and amount line, as in a receipt. */
export function Line({ label, value, strong }: { label: ReactNode; value: number; strong?: boolean }) {
  return (
    <div className={cx(styles.line, strong && styles.strong)}>
      <span>{label}</span>
      <span data-money="">{money(value)}</span>
    </div>
  )
}

/** The note icon on a row or toolbar. Filled in when there is a note; opens the note to read and edit. */
export function NoteButton({ id, name, note, className, isOpen, onOpenChange }: { id: string; name: string; note: string | undefined; className?: string; /** Controlled, for opening it from a menu item. */ isOpen?: boolean; onOpenChange?: (open: boolean) => void }) {
  return (
    <PopoverTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <Button variant="quiet" size="sm" iconOnly aria-label={note ? `Note on ${name}` : `Add a note to ${name}`} className={cx(styles.note, note && styles.hasNote, className)}>
        <Icon name="note" size={16} />
      </Button>
      <Popover aria-label={`Note on ${name}`} placement="bottom start">
        {(close) => <NoteEditor id={id} name={name} note={note ?? ''} close={close} />}
      </Popover>
    </PopoverTrigger>
  )
}

function NoteEditor({ id, name, note, close }: { id: string; name: string; note: string; close: () => void }) {
  const [text, setText] = useState(note)
  const [editing, setEditing] = useState(!note) // an existing note opens as it reads; an empty one opens ready to type
  const save = () => {
    if (text !== note) run(mutate('notes-save-undoable', { id, note: text }))
    close()
  }
  return (
    <div className={styles.noteBody}>
      <div className={styles.noteHead}>
        <b className={styles.title}>{name}</b>
        <Button variant="quiet" size="sm" onPress={() => setEditing(!editing)}>{editing ? 'Preview' : 'Edit'}</Button>
      </div>
      {editing ? (
        <textarea
          className={styles.textarea}
          aria-label={`Note on ${name}`}
          placeholder="Write a note. Markdown works: **bold**, lists, links."
          value={text}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && save()}
        />
      ) : (
        <div className={styles.md}>{text.trim() ? <Markdown text={text} /> : <p className={styles.hint}>Nothing written yet.</p>}</div>
      )}
      <div className={styles.actions}>
        {note && <Button variant="quiet" size="sm" onPress={() => { run(mutate('notes-save-undoable', { id, note: '' })); close() }}>Remove</Button>}
        <Button variant="accent" size="sm" onPress={save}>{text !== note ? 'Save' : 'Done'}</Button>
      </div>
    </div>
  )
}

type CellProps = { view: View; month: string; sheet: Sheet | undefined; category: Category }
type BalanceProps = CellProps & { /** A secondary month: smaller, no pill padding. */ compact?: boolean }

/** The small menu beside a budgeted amount: fill it in from history instead of typing. */
export function BudgetMenu(props: CellProps) {
  const actions = budgetActions(props)
  return (
    <MenuTrigger>
      <Button variant="quiet" size="sm" iconOnly aria-label={`Budget actions for ${props.category.name}`} className={styles.caret}><Icon name="down" size={14} /></Button>
      <Menu placement="bottom end">
        {actions.slice(0, 5).map((a) => <MenuItem key={a.label} onAction={a.run}>{a.label}</MenuItem>)}
        <MenuSeparator />
        {actions.slice(5).map((a) => <MenuItem key={a.label} icon={a.icon} onAction={a.run}>{a.label}</MenuItem>)}
      </Menu>
    </MenuTrigger>
  )
}

function rolloverHint(tracking: boolean, on: boolean) {
  if (tracking) return on ? 'This balance, over or under, carries into next month.' : 'Each month starts fresh from what was budgeted.'
  return on ? 'A negative balance carries into next month instead of coming out of To Budget.' : 'Overspending is taken out of next month’s To Budget.'
}

/**
 * A category's balance. Press it to move money in or out, or to let overspending roll over.
 * Its colour tells the story: red is overspent, green met its goal, amber is short of it.
 */
export function BalanceButton({ view, month, sheet, category: c, compact }: BalanceProps) {
  const balance = num(sheet, `leftover-${c.id}`)
  const budgeted = num(sheet, `budget-${c.id}`)
  const goal = num(sheet, `goal-${c.id}`)
  const longGoal = num(sheet, `long-goal-${c.id}`) === 1 || flag(sheet, `long-goal-${c.id}`)
  const carryover = flag(sheet, `carryover-${c.id}`)
  const met = goal > 0 && (longGoal ? balance : budgeted) >= goal
  const ref = useBump<HTMLSpanElement>(balance)
  const tone = balance < 0 ? styles.negative : goal > 0 ? (met ? styles.met : styles.short) : balance === 0 ? styles.zero : undefined
  const notes = [balance < 0 && 'overspent', carryover && 'overspending rolls over', goal > 0 && (met ? 'goal met' : 'short of its goal')].filter(Boolean).join(', ')
  return (
    <PopoverTrigger>
      <Button variant="quiet" size="sm" aria-label={`Balance of ${c.name}, ${money(balance)}${notes && `, ${notes}`}`} className={styles.balance}>
        <span ref={ref} data-money="" className={cx(styles.pill, tone, compact && styles.compact)}>
          {carryover && <Icon name="redo" size={13} />}
          {goal > 0 && balance >= 0 && <i className={styles.dot} />}
          {money(balance)}
        </span>
      </Button>
      <Popover aria-label={`Balance of ${c.name}`} placement="bottom end">
        {(close) => (
          <div className={styles.panel}>
            <b className={styles.title}>{c.name}</b>
            <Line label="Balance" value={balance} strong />
            {goal > 0 && <Line label={longGoal ? 'Balance goal' : 'Budget goal this month'} value={goal} />}
            {goal > 0 && <p data-money="" className={cx(styles.hint, met ? styles.met : styles.short)}>{met ? 'Goal met' : `${money(goal - (longGoal ? balance : budgeted))} short of the goal`}</p>}
            {!view.tracking && balance < 0 && (
              <MoveForm
                label="Cover"
                amount={-balance}
                targetLabel="From"
                targets={targets(view, sheet, { toBudget: true, exclude: [c.id], funded: true })}
                cta="Cover overspending"
                onSubmit={(amount, from) => mutate('budget/cover-overspending', { month, to: c.id, from, amount, currencyCode: view.currency }).then(close)}
              />
            )}
            {!view.tracking && balance > 0 && (
              <MoveForm
                label="Transfer"
                amount={balance}
                targetLabel="To"
                targets={targets(view, sheet, { toBudget: true, exclude: [c.id] })}
                cta="Transfer"
                onSubmit={(amount, to) => mutate('budget/transfer-category', { month, amount, from: c.id, to, currencyCode: view.currency }).then(close)}
              />
            )}
            <Switch isSelected={carryover} onChange={(on) => run(mutate('budget/set-carryover', { startMonth: month, category: c.id, flag: on }))}>Roll over overspending</Switch>
            <p className={styles.hint}>{rolloverHint(view.tracking, carryover)}</p>
          </div>
        )}
      </Popover>
    </PopoverTrigger>
  )
}
