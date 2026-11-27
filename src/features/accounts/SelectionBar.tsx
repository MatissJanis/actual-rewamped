import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { validForMergeExplanation } from '@actual-app/core/shared/merge'
import { money, months } from '../../format'
import { AccountPicker, Button, CategoryPicker, Combobox, DateInput, Icon, Menu, MenuItem, MenuSeparator, MenuTrigger, PayeePicker, Select, TextField, Tooltip, confirm, toast } from '../../ui'
import type { Lookups } from './lookups'
import { bulkDelete, bulkDuplicate, bulkEdit, bulkSchedule, canTransfer, countReconciled, makeTransfer, mergeTwo, runRulesOn } from './actions'
import { parseAmount } from './amount'
import type { BulkField, NotesMode } from './actions'
import { selectionTotal, useSchedules } from './queries'
import type { Tx } from './queries'
import styles from './SelectionBar.module.css'
import { exportSelected } from './import/export'

type Editing = Exclude<BulkField, 'cleared'> | 'schedule' | null
const labels: Record<Exclude<Editing, null>, string> = { date: 'Date', payee: 'Payee', notes: 'Notes', category: 'Category', account: 'Account', amount: 'Amount', schedule: 'Schedule' }

// Each selection is a new Set; numbering them gives the total's query a key that changes exactly when the selection does.
const stamps = new WeakMap<object, number>()
let stamped = 0
const stamp = (set: object) => stamps.get(set) ?? (stamps.set(set, ++stamped), stamped)

type Props = {
  ids: ReadonlySet<string>
  /** The transactions (and split lines) currently loaded in the table, to judge transfer / merge for a pair. */
  loaded: Map<string, Tx>
  L: Lookups
  /** Clear the selection. */
  onDone: () => void
}

/** The bar that floats up when transactions are selected: count, total, and what can be done to all of them. */
export function SelectionBar({ ids, loaded, L, onDone }: Props) {
  const list = [...ids]
  const [editing, setEditing] = useState<Editing>(null)
  const [value, setValue] = useState<string | null>(null)
  const [mode, setMode] = useState<NotesMode>('replace')
  const [find, setFind] = useState('')
  const [useRegex, setUseRegex] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data: schedules = [] } = useSchedules()

  const { data: total } = useQuery({ queryKey: ['selected-total', stamp(ids)], queryFn: () => selectionTotal(list), placeholderData: keepPreviousData })

  const pair = list.length === 2 ? ([loaded.get(list[0]), loaded.get(list[1])] as const) : null
  const whole = !!pair?.[0] && !!pair[1] && !pair[0].is_child && !pair[1].is_child // two whole transactions, not split lines
  const transferable = whole && canTransfer(pair[0]!, pair[1]!)
  const mergeable = whole && !validForMergeExplanation(pair[0], pair[1])
  const n = list.length
  const things = n === 1 ? '1 transaction' : `${n} transactions`

  /** Run an action, asking first when it would change reconciled transactions. */
  async function run(action: () => Promise<unknown>, opts: { guard?: boolean; done?: string; clear?: boolean } = {}) {
    setBusy(true)
    try {
      const locked = opts.guard ? await countReconciled(list) : 0
      if (locked && !(await confirm({ title: 'Change reconciled transactions?', body: `${locked} of the selected ${n === 1 ? 'transaction is' : 'transactions are'} locked by reconciliation. Changing them can make your reconciled balance stop matching the bank.`, confirmLabel: 'Change them anyway', danger: true }))) return
      await action()
      if (opts.done) toast(opts.done)
      if (opts.clear) onDone()
      setEditing(null)
    } catch (e) {
      if (e instanceof Error && e.message) toast(e.message, { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const ctx = { accounts: L.accounts, transferAccount: L.transferAccount }
  function open(field: Editing) {
    setValue(field === 'date' ? months.currentDay() : field === 'notes' || field === 'amount' ? '' : null)
    setMode('replace')
    setFind('')
    setEditing(field)
  }
  function apply() {
    if (!editing) return
    if (editing === 'schedule') return void run(() => bulkSchedule(list, value), { done: `Linked ${things} to the schedule` })
    if ((editing === 'date' || editing === 'account') && !value) return
    if (editing === 'amount' && parseAmount(value ?? '', 0) === null) return void toast('That is not an amount', { tone: 'error' })
    if (editing === 'notes' && mode === 'findAndReplace' && !find) return
    void run(
      async () => {
        const changed = await bulkEdit(list, editing, value, { ...ctx, notesMode: mode, find, useRegex })
        toast(changed ? `${labels[editing]} set on ${things}` : 'Nothing to change there')
      },
      { guard: editing !== 'notes' && editing !== 'category' },
    )
  }

  const remove = () =>
    void confirm({ title: `Delete ${things}?`, body: 'Transfers lose their other side too. Undo brings them back.', confirmLabel: 'Delete', danger: true }).then((ok) => (ok ? run(() => bulkDelete(list), { guard: true, done: `Deleted ${things}`, clear: true }) : undefined))

  // Actual's keys for the selection: a letter per action. They stand down while typing, in a cell (where typing edits it) and under anything open on top.
  const keys = useRef<Record<string, () => void>>({})
  useEffect(() => {
    keys.current = {
      a: () => open('account'), p: () => open('payee'), n: () => open('notes'), c: () => open('category'), m: () => open('amount'), s: () => open('schedule'),
      l: () => void run(() => bulkEdit(list, 'cleared', true, ctx), { done: `Marked ${things} cleared` }),
      d: remove,
      escape: () => (editing ? setEditing(null) : onDone()),
    }
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || t?.closest('input:not([type=checkbox]), textarea, select, [contenteditable], [role=dialog], [role=alertdialog], [role=menu], [role=listbox]')) return
      const act = keys.current[e.key.toLowerCase()]
      if (!act || (e.key !== 'Escape' && t?.closest('[data-cell]'))) return // in a cell a letter starts editing it
      e.preventDefault()
      act()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const scheduleItems = schedules.filter((s) => !s.completed).map((s) => ({ id: s.id, label: s.name || L.payee.get(s._payee ?? '')?.name || 'Unnamed schedule', hint: s.next_date ?? undefined }))

  return (
    <div className={styles.bar} role="toolbar" aria-label={`${things} selected`}>
      <div className={styles.count}>
        <b>{n}</b> selected
        {busy ? (
          // one engine call does the whole batch, so there is no percentage to show: say it is working until it answers
          <span className={styles.total} role="status"><i className={styles.spinner} aria-hidden="true" />Working on {things}</span>
        ) : <span className={styles.total} data-money>{total === undefined ? '' : money(total, { sign: true })}</span>}
      </div>

      {editing ? (
        <form
          className={styles.edit}
          onSubmit={(e) => {
            e.preventDefault()
            apply()
          }}
        >
          <span className={styles.label}>{editing === 'schedule' ? 'Link to' : `Set ${labels[editing].toLowerCase()}`}</span>
          {editing === 'date' && <DateInput aria-label="New date" value={value} onChange={setValue} />}
          {editing === 'payee' && <PayeePicker aria-label="New payee" clearable autoFocus value={value} onChange={setValue} className={styles.picker} />}
          {editing === 'category' && <CategoryPicker aria-label="New category" clearable autoFocus value={value} onChange={setValue} className={styles.picker} />}
          {editing === 'account' && <AccountPicker aria-label="New account" autoFocus value={value} onChange={setValue} className={styles.picker} />}
          {editing === 'schedule' && <Combobox aria-label="Schedule" placeholder="Schedule" autoFocus items={scheduleItems} value={value} onChange={setValue} className={styles.picker} />}
          {editing === 'amount' && <TextField aria-label="New amount. No sign keeps each one's direction, + is money in, - is money out" placeholder="0.00, +0.00 or -0.00" autoFocus value={value ?? ''} onChange={setValue} className={styles.picker} />}
          {editing === 'notes' && (
            <>
              <Select aria-label="How to change the notes" items={[{ id: 'replace', label: 'Replace with' }, { id: 'prepend', label: 'Put before' }, { id: 'append', label: 'Put after' }, { id: 'findAndReplace', label: 'Find' }]} value={mode} onChange={(m) => setMode(m as NotesMode)} />
              {mode === 'findAndReplace' && (
                <>
                  <TextField aria-label="Find in notes" placeholder={useRegex ? 'Pattern' : 'Text to find'} autoFocus value={find} onChange={setFind} className={styles.short} />
                  <Tooltip label="Treat the search as a regular expression"><Button variant="quiet" size="sm" className={styles.onDark} aria-pressed={useRegex} aria-label="Regular expression" onPress={() => setUseRegex(!useRegex)}>.*</Button></Tooltip>
                  <span className={styles.label}>replace with</span>
                </>
              )}
              <TextField aria-label={mode === 'findAndReplace' ? 'Replacement' : 'Notes'} placeholder={mode === 'findAndReplace' ? 'Nothing' : 'Notes'} autoFocus={mode !== 'findAndReplace'} value={value ?? ''} onChange={setValue} className={mode === 'findAndReplace' ? styles.short : styles.picker} />
            </>
          )}
          <Button variant="onColor" size="sm" type="submit" isPending={busy} isDisabled={editing === 'schedule' && !value}>Apply</Button>
          <Button variant="quiet" size="sm" className={styles.onDark} onPress={() => setEditing(null)}>Cancel</Button>
        </form>
      ) : (
        <div className={styles.actions}>
          <MenuTrigger>
            <Button variant="quiet" size="sm" className={styles.onDark} isDisabled={busy}><Icon name="edit" size={16} />Edit<Icon name="up" size={12} /></Button>
            <Menu placement="top start">
              <MenuItem onAction={() => open('date')}>Date</MenuItem>
              <MenuItem onAction={() => open('account')}>Account</MenuItem>
              <MenuItem onAction={() => open('payee')}>Payee</MenuItem>
              <MenuItem onAction={() => open('notes')}>Notes</MenuItem>
              <MenuItem onAction={() => open('category')}>Category</MenuItem>
              <MenuItem onAction={() => open('amount')}>Amount</MenuItem>
              <MenuSeparator />
              <MenuItem icon="check" onAction={() => void run(() => bulkEdit(list, 'cleared', true, ctx), { done: `Marked ${things} cleared` })}>Mark cleared</MenuItem>
              <MenuItem onAction={() => void run(() => bulkEdit(list, 'cleared', false, ctx), { done: `Marked ${things} not cleared (reconciled ones stay)` })}>Mark not cleared</MenuItem>
            </Menu>
          </MenuTrigger>
          <Button variant="quiet" size="sm" className={styles.onDark} isDisabled={busy} onPress={() => void run(() => bulkDuplicate(list), { done: `Duplicated ${things}` })}>Duplicate</Button>
          <MenuTrigger>
            <Button variant="quiet" size="sm" className={styles.onDark} isDisabled={busy}>More<Icon name="up" size={12} /></Button>
            <Menu placement="top start">
              <MenuItem icon="rules" onAction={() => void run(async () => {
                const { changed, errors } = await runRulesOn(list)
                if (errors.length) toast(`Some rule formulas failed: ${errors.join('; ')}`, { tone: 'error' })
                toast(changed ? `Rules changed ${changed === 1 ? '1 transaction' : `${changed} transactions`}` : 'The rules had nothing to change')
              }, { guard: true })}>Run rules</MenuItem>
              <MenuSeparator />
              <MenuItem icon="schedules" onAction={() => open('schedule')}>Link to a schedule</MenuItem>
              <MenuItem onAction={() => void run(() => bulkSchedule(list, null), { done: `Unlinked ${things} from schedules` })}>Unlink from schedule</MenuItem>
              <MenuSeparator />
              <MenuItem icon="download" onAction={() => void exportSelected(list)}>Export to CSV</MenuItem>
              <MenuSeparator />
              <MenuItem icon="transfer" isDisabled={!transferable} hint={transferable ? undefined : 'pick 2 that cancel out'} onAction={() => void run(() => makeTransfer([list[0], list[1]], L.payees, L.accounts), { guard: true, done: 'Linked as a transfer', clear: true })}>Make a transfer</MenuItem>
              <MenuItem isDisabled={!mergeable} hint={mergeable ? undefined : 'pick 2 alike'} onAction={() => void run(() => mergeTwo([list[0], list[1]]), { done: 'Merged into one', clear: true })}>Merge duplicates</MenuItem>
            </Menu>
          </MenuTrigger>
          <Button
            variant="quiet"
            size="sm"
            className={styles.danger}
            isDisabled={busy}
            onPress={remove}
          >
            <Icon name="trash" size={16} />Delete
          </Button>
        </div>
      )}
      <Button variant="quiet" size="sm" iconOnly className={styles.onDark} aria-label="Clear selection" onPress={onDone}><Icon name="close" size={16} /></Button>
    </div>
  )
}
