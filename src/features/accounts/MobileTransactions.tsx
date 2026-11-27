import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { addSplitTransaction, deleteTransaction, makeEmptySplitSubtransactions, realizeTempTransactions, splitTransaction, ungroupTransaction, ungroupTransactions, updateTransaction } from '@actual-app/core/shared/transactions'
import type { Account } from '../../data'
import { money, months, parseMoney } from '../../format'
import { AccountPicker, Button, CategoryPicker, DateInput, Dialog, EmptyState, Icon, PayeePicker, Skeleton, Switch, TextField, cx, toast } from '../../ui'
import { addTransactions, applyRules, bulkDuplicate, deleteOne, distribute, draftProblem, saveEdited, saveTransaction } from './actions'
import { parseAmount } from './amount'
import { useLookups } from './lookups'
import type { Lookups } from './lookups'
import { PAGE, useTransactionPages } from './queries'
import type { Spec, Tx } from './queries'
import { categoryMode, change, confirmLocked, lockedFields } from './edit'
import type { DataField } from './edit'
import styles from './MobileTransactions.module.css'

type Row = { kind: 'day'; day: string; total: number } | { kind: 'tx'; tx: Tx; group: number }
const DAY_H = 40
const TX_H = 64

type Props = {
  spec: Spec
  /** Single-account view: rows leave the account name out, and new transactions land in it. */
  account?: Account
  /** Whether the editor is open on a new transaction (the screen's add button owns this). */
  adding: boolean
  onAddingChange: (adding: boolean) => void
}

/**
 * The phone's transaction list: the same paged queries as the desktop table, drawn as rows grouped by day.
 * A tap opens the transaction in a sheet (`Editor`); the round mark clears it in place.
 * ponytail: no multi-select, running balance or upcoming-schedule rows here; those stay on the desktop table until asked for.
 */
export function MobileTransactions({ spec, account, adding, onAddingChange }: Props) {
  const specKey = JSON.stringify(spec)
  const [pages, setPages] = useState(1)
  const [visible, setVisible] = useState<readonly [number, number]>([0, 0])
  const [seenKey, setSeenKey] = useState(specKey)
  if (seenKey !== specKey) {
    setSeenKey(specKey)
    setPages(1)
    setVisible([0, 0])
  }
  const L = useLookups()
  const results = useTransactionPages(spec, pages, visible, false)
  const loading = !results[0]?.data
  const isFetching = results.some((r) => r.isFetching)
  const full = (results[results.length - 1]?.data?.rows.length ?? 0) >= PAGE
  const stamp = results.map((r) => r.dataUpdatedAt).join()
  const groups = useMemo(() => {
    // A page that was not refetched after an edit can repeat a row that moved; the first copy wins (as in the table).
    const seen = new Set<string>()
    return results.flatMap((r) => r.data?.rows ?? []).filter((t) => !seen.has(t.id) && seen.add(t.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp])
  const byDay = spec.sort.field === 'date'
  const rows = useMemo(() => {
    const rows: Row[] = []
    let head: Extract<Row, { kind: 'day' }> | null = null
    groups.forEach((tx, group) => {
      if (byDay && head?.day !== tx.date) rows.push((head = { kind: 'day', day: tx.date, total: 0 }))
      if (head) head.total += tx.amount
      rows.push({ kind: 'tx', tx, group })
    })
    return rows
  }, [groups, byDay])

  const list = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState(0)
  const hasRows = rows.length > 0
  useLayoutEffect(() => {
    const measure = () => setOffset(list.current ? Math.round(list.current.getBoundingClientRect().top + window.scrollY) : 0)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(document.body)
    return () => observer.disconnect()
  }, [hasRows])
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual hands out fresh functions each render; nothing here memoises on them
  const virtual = useWindowVirtualizer({ count: rows.length, estimateSize: (i) => (rows[i]?.kind === 'day' ? DAY_H : TX_H), overscan: 10, scrollMargin: offset })
  useLayoutEffect(() => virtual.measure(), [rows, virtual])
  const items = virtual.getVirtualItems()
  const first = items[0]?.index ?? 0
  const last = items[items.length - 1]?.index ?? 0
  useEffect(() => {
    // Which pages the rows on screen come from, so only those stay live.
    const pageAt = (i: number) => {
      const row = rows[Math.min(i, rows.length - 1)]
      const next = row?.kind === 'day' ? rows[i + 1] : row
      return next?.kind === 'tx' ? Math.floor(next.group / PAGE) : 0
    }
    const next: [number, number] = [pageAt(first), pageAt(last)]
    setVisible((v) => (v[0] === next[0] && v[1] === next[1] ? v : next))
    if (full && !isFetching && last >= rows.length - 30) setPages((n) => n + 1)
  }, [full, isFetching, first, last, rows])

  const [open, setOpen] = useState<Tx | null>(null)
  const flat = useMemo(() => ungroupTransactions(groups), [groups])
  const narrowed = spec.conditions.length > 0 || spec.search.trim() !== ''

  return (
    <>
      {loading ? (
        <div className={styles.loading}>{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={44} />)}</div>
      ) : !rows.length ? (
        narrowed ? (
          <EmptyState icon="search" title="Nothing matches">Try a payee, a category, a date, or an amount like 38.90. Or remove a filter.</EmptyState>
        ) : (
          <EmptyState icon="accounts" title="Nothing here yet" action={<Button variant="accent" onPress={() => onAddingChange(true)}><Icon name="plus" size={16} />Add transaction</Button>}>
            The first transaction lands right here.
          </EmptyState>
        )
      ) : (
        <div ref={list} role="list" aria-label="Transactions" className={styles.list} style={{ height: virtual.getTotalSize() }}>
          {items.map((item) => {
            const row = rows[item.index]
            if (!row) return null
            const style: CSSProperties = { height: item.size, transform: `translateY(${item.start - offset}px)` }
            if (row.kind === 'day') {
              return (
                <div key={row.day} role="listitem" className={styles.day} style={style}>
                  <span>{dayLabel(row.day)}</span>
                  <span data-money="">{money(row.total, { sign: true })}</span>
                </div>
              )
            }
            return <TxItem key={row.tx.id} tx={row.tx} L={L} showAccount={!account} style={style} onOpen={setOpen} onClear={(tx) => void saveTransaction(flat, { ...tx, cleared: !tx.cleared }).catch(() => {})} />
          })}
        </div>
      )}
      {!loading && full && <div className={styles.more} aria-live="polite">Loading more…</div>}
      {(open || adding) && (
        <Editor
          key={open?.id ?? 'new'}
          original={open}
          account={account}
          L={L}
          onClose={() => {
            setOpen(null)
            onAddingChange(false)
          }}
        />
      )}
    </>
  )
}

const today = months.currentDay()
function dayLabel(day: string) {
  if (day === today) return 'Today'
  if (day === months.subDays(today, 1)) return 'Yesterday'
  return months.format(day, day.startsWith(today.slice(0, 4)) ? 'EEEE d MMMM' : 'd MMMM yyyy')
}

type ItemProps = { tx: Tx; L: Lookups; showAccount: boolean; style: CSSProperties; onOpen: (tx: Tx) => void; onClear: (tx: Tx) => void }

function TxItem({ tx, L, showAccount, style, onOpen, onClear }: ItemProps) {
  const transfer = L.transferAccount(tx.payee)
  // a split keeps its payees on its lines: name the one they share, if they do
  const lines = tx.subtransactions ?? []
  const shared = tx.is_parent && lines.length > 0 && lines.every((l) => l.payee === lines[0].payee) ? lines[0].payee : tx.payee
  const payee = transfer ? transfer.name : (L.transferAccount(shared)?.name ?? L.payee.get(shared ?? '')?.name ?? '')
  const mode = categoryMode(tx, L)
  const category = L.category.get(tx.category ?? '')
  const name = payee || 'transaction'
  return (
    <div role="listitem" className={styles.item} style={style}>
      {tx.reconciled ? (
        <span className={cx(styles.clr, styles.locked)} role="img" aria-label="Reconciled"><Icon name="lock" size={14} /></span>
      ) : (
        <button type="button" className={styles.clr} aria-pressed={!!tx.cleared} aria-label={`${name} cleared`} onClick={() => onClear(tx)}><Icon name="check" size={14} /></button>
      )}
      <button type="button" className={styles.main} aria-label={`${name}, ${money(tx.amount, { sign: true })}. Edit`} onClick={() => onOpen(tx)}>
        <span className={styles.payee}>
          {transfer && <Icon name="transfer" size={15} />}
          {payee || <span className={styles.none}>{tx.is_parent ? 'Several payees' : 'No payee'}</span>}
        </span>
        <span data-money="" className={cx(styles.amount, tx.amount > 0 && styles.positive)}>{money(tx.amount, { sign: true })}</span>
        <span className={styles.sub}>
          {mode === 'edit' ? (
            category ? <span className={styles.chip} style={category.color ? ({ '--g': category.color } as CSSProperties) : undefined}>{category.name}</span> : <span className={cx(styles.chip, styles.todo)}>Categorise</span>
          ) : (
            <span className={styles.chip}>{mode === 'split' ? `Split · ${tx.subtransactions?.length ?? 0}` : mode === 'off' ? 'Off budget' : 'Transfer'}</span>
          )}
          {showAccount && <span className={styles.account}>{L.account.get(tx.account)?.name}</span>}
          {/* tags are plain text here, the whole row being one button; filter by tag from the Filter button */}
          {tx.notes && <span className={styles.notes}>{tx.notes}</span>}
        </span>
      </button>
    </div>
  )
}

// ---------- the editor ----------

type EditorProps = { /** The transaction with its split lines, or null for a new one. */ original: Tx | null; account?: Account; L: Lookups; onClose: () => void }

/**
 * One transaction, edited as a whole in a sheet and saved with one button. It works on a copy (parent first, then split lines)
 * through Actual's own split helpers and the table's `change`, so every rule the table follows holds here too.
 * A split keeps its payees on the lines, as Actual does, so the top payee field gives way to one per line.
 * ponytail: a rule that would split a new transaction only fills its fields here; the desktop row builds the lines.
 */
function Editor({ original, account, L, onClose }: EditorProps) {
  const before = useMemo(() => (original ? ungroupTransaction(original) : null), [original])
  const [draft, setDraft] = useState<Tx[]>(() => before ?? [{ id: 'temp', date: months.currentDay(), account: account?.id ?? '', amount: 0, cleared: false }])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [parent, ...lines] = draft
  // Money out unless it already is money in. The toggle owns the sign; the field holds the bare number.
  const [sign, setSign] = useState<1 | -1>(parent.amount > 0 ? 1 : -1)
  const [amountText, setAmountText] = useState(parent.amount ? money(Math.abs(parent.amount)) : '')
  const mode = categoryMode(parent, L)
  const left = parent.amount - lines.reduce((s, l) => s + l.amount, 0)

  function set(id: string, field: DataField, value: unknown) {
    setError('')
    const tx = draft.find((t) => t.id === id)
    const next = tx && change(tx, field, value, L)
    if (!next) return
    const updated = updateTransaction(draft, next).data
    setDraft(updated)
    // A new transaction takes what the payee's rules would fill in, where it is still empty.
    if (!original && field === 'payee' && updated.length === 1 && next.payee) {
      void applyRules(next).then((after) =>
        setDraft((now) => (now.length === 1 && now[0].payee === next.payee ? [{ ...now[0], category: now[0].category ?? after.category, notes: now[0].notes || after.notes }] : now)),
      ).catch(() => {})
    }
  }
  function setAmount(text: string, s: 1 | -1) {
    setAmountText(text)
    setSign(s)
    const cents = text.trim() === '' ? 0 : parseMoney(text)
    if (cents !== null) set(parent.id, 'amount', s * Math.abs(cents))
  }

  async function save() {
    const problem = parseMoney(amountText || '0') === null ? 'That is not an amount' : draftProblem(draft)
    setError(problem)
    if (problem) return
    if (before?.[0].reconciled && [...lockedFields].some((f) => before[0][f as keyof Tx] !== parent[f as keyof Tx]) && !(await confirmLocked())) return
    setBusy(true)
    try {
      await (before ? saveEdited(before, draft) : addTransactions(realizeTempTransactions(draft)))
      onClose()
    } catch {
      setBusy(false) // mutate already showed the error; the sheet stays open with what was typed
    }
  }
  const act = (run: Promise<unknown>, done: string) => {
    setBusy(true)
    void run.then(() => (toast(done), onClose()), () => setBusy(false))
  }

  return (
    <Dialog title={original ? 'Transaction' : 'New transaction'} isOpen onOpenChange={(open) => !open && onClose()}>
      <form
        className={styles.editor}
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className={styles.amountBox} data-sign={sign > 0 ? 'in' : 'out'}>
          <div className={styles.signs} role="group" aria-label="Direction">
            <button type="button" aria-pressed={sign < 0} onClick={() => setAmount(amountText, -1)}>Payment</button>
            <button type="button" aria-pressed={sign > 0} onClick={() => setAmount(amountText, 1)}>Deposit</button>
          </div>
          <input className={styles.amountInput} aria-label="Amount" inputMode="decimal" enterKeyHint="next" autoComplete="off" placeholder={money(0)} autoFocus={!original} value={amountText} onChange={(e) => setAmount(e.target.value, sign)} onFocus={(e) => e.currentTarget.select()} />
        </div>

        {mode !== 'split' && <PayeePicker label="Payee" clearable value={parent.payee ?? null} onChange={(v) => set(parent.id, 'payee', v)} />}
        {mode === 'edit' ? (
          <CategoryPicker label="Category" clearable allowSplit month={parent.date ? months.monthFromDate(parent.date) : undefined} value={parent.category ?? null} onChange={(v) => (v === 'split' ? setDraft(splitTransaction(draft, parent.id, makeEmptySplitSubtransactions).data) : set(parent.id, 'category', v))} />
        ) : mode !== 'split' ? (
          <p className={styles.fixed}>{mode === 'off' ? 'Off budget accounts have no categories.' : 'A transfer inside the budget needs no category.'}</p>
        ) : (
          <fieldset className={styles.split}>
            <legend>Split</legend>
            {lines.map((line, i) => (
              <div key={line.id} className={styles.line}>
                <PayeePicker aria-label={`Payee of split line ${i + 1}`} clearable value={line.payee ?? null} onChange={(v) => set(line.id, 'payee', v)} />
                <CategoryPicker aria-label={`Category of split line ${i + 1}`} clearable month={parent.date ? months.monthFromDate(parent.date) : undefined} value={line.category ?? null} onChange={(v) => set(line.id, 'category', v)} />
                <LineAmount key={line.amount} line={line} sign={sign} label={`Amount of split line ${i + 1}`} onCommit={(cents) => set(line.id, 'amount', cents)} />
                <Button variant="quiet" iconOnly aria-label={`Remove split line ${i + 1}`} onPress={() => setDraft(deleteTransaction(draft, line.id).data)}><Icon name="close" size={16} /></Button>
              </div>
            ))}
            <div className={styles.splitFoot}>
              <Button size="sm" onPress={() => setDraft(addSplitTransaction(draft, parent.id).data)}><Icon name="plus" size={16} />Add line</Button>
              {left !== 0 ? (
                <>
                  <span className={styles.left} data-money="">{money(left)} left</span>
                  <Button size="sm" onPress={() => setDraft(distribute(draft, parent.id).reduce((d, l) => updateTransaction(d, l).data, draft))}>Distribute</Button>
                </>
              ) : (
                <span className={styles.ok}><Icon name="check" size={14} />Adds up</span>
              )}
            </div>
          </fieldset>
        )}
        <div className={styles.pair}>
          <AccountPicker label="Account" value={parent.account || null} onChange={(v) => set(parent.id, 'account', v)} />
          <DateInput label="Date" value={parent.date || null} onChange={(v) => set(parent.id, 'date', v)} />
        </div>
        <TextField label="Notes" placeholder="Add a note or a #tag" autoComplete="off" enterKeyHint="done" value={parent.notes ?? ''} onChange={(v) => set(parent.id, 'notes', v)} />
        <Switch isSelected={!!parent.cleared} isDisabled={!!parent.reconciled} onChange={(on) => set(parent.id, 'cleared', on)}>{parent.reconciled ? 'Reconciled' : 'Cleared'}</Switch>

        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.actions}>
          {original && (
            <>
              <Button variant="quiet" iconOnly aria-label="Delete transaction" isDisabled={busy} onPress={() => act(deleteOne(before!, original.id), 'Transaction deleted')}><Icon name="trash" /></Button>
              <Button variant="quiet" iconOnly aria-label="Duplicate transaction" isDisabled={busy} onPress={() => act(bulkDuplicate([original.id]), 'Transaction duplicated')}><Icon name="copy" /></Button>
            </>
          )}
          <Button type="submit" variant="accent" isPending={busy}>{original ? 'Save' : 'Add transaction'}</Button>
        </div>
        {original?.imported_payee && <p className={styles.meta}>Imported as {original.imported_payee}</p>}
      </form>
    </Dialog>
  )
}

/** A split line's amount: typed like the table's cell (no sign follows the transaction's direction), committed on leaving the field. */
function LineAmount({ line, sign, label, onCommit }: { line: Tx; sign: 1 | -1; label: string; onCommit: (cents: number) => void }) {
  return (
    <input
      className={styles.lineAmount}
      aria-label={label}
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      placeholder={money(0)}
      defaultValue={line.amount ? money(Math.abs(line.amount)) : ''}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
      onBlur={(e) => {
        const cents = parseAmount(e.currentTarget.value, line.amount, sign)
        if (cents === null) toast('That is not an amount', { tone: 'error' })
        else onCommit(cents)
      }}
    />
  )
}
