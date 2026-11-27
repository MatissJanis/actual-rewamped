import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { addSplitTransaction, deleteTransaction, isTemporaryId, makeChild, makeEmptySplitSubtransactions, realizeTempTransactions, recalculateSplit, splitTransaction, ungroupTransaction, ungroupTransactions, updateTransaction } from '@actual-app/core/shared/transactions'
import { invalidateAll } from '../../data'
import { send } from '../../engine'
import type { Account } from '../../data'
import { dateShort, money, months, parseMoney } from '../../format'
import { AccountPicker, Button, CategoryPicker, Checkbox, ColumnHeader, DateInput, EmptyState, Icon, Link, PayeePicker, Skeleton, Table, TableHeader, TableRow, Tooltip, confirm, cx, toast } from '../../ui'
import { SelectionBar } from './SelectionBar'
import { addSplitLine, addTransactions, applyRules, deleteOne, distribute, draftProblem, saveDistribution, saveTransaction, splitExisting } from './actions'
import { amountText, parseAmount } from './amount'
import { EditorShell, Notes, TextEditor } from './cells'
import type { Move } from './cells'
import { useLookups } from './lookups'
import type { Lookups } from './lookups'
import { categoryMode, change, confirmLocked, lockedFields, noCategory } from './edit'
import type { DataField } from './edit'
import { PAGE, defaultSort, fetchAllIds, useTransactionPages, useUpcoming } from './queries'
import type { Sort, SortField, Spec, Tx, Upcoming } from './queries'
import styles from './TransactionTable.module.css'

type Field = 'date' | 'account' | 'payee' | 'notes' | 'category' | 'amount' | 'payment' | 'deposit'
type Active = { id: string; field: Field } | null
type Row =
  | { kind: 'tx'; tx: Tx; parent?: Tx; lines?: Tx[]; balance?: number; /** Just added, still on its way to the engine. */ saving?: boolean; collapsed?: boolean }
  | { kind: 'foot'; parent: Tx; remaining: number }
  | { kind: 'upcoming'; item: Upcoming; balance?: number }

const ROW_H = 50

function fieldsOf(tx: Tx, L: Lookups, showAccount: boolean, splitAmount: boolean): Field[] {
  const category = categoryMode(tx, L) === 'edit' ? (['category'] as const) : []
  const amount = splitAmount ? (['payment', 'deposit'] as const) : (['amount'] as const)
  if (tx.is_child) return ['payee', 'notes', ...category, ...amount]
  return ['date', ...(showAccount ? (['account'] as const) : []), 'payee', 'notes', ...category, ...amount]
}

const thisYear = months.currentDay().slice(0, 4)
const showDate = (day: string) => (day.startsWith(thisYear) ? dateShort(day) : `${dateShort(day)} ${day.slice(2, 4)}`)

type RowOptions = { patch?: (t: Tx) => Tx; balances?: Map<string, number> | null; isCollapsed?: (id: string) => boolean; saving?: boolean }

function buildRows(groups: Tx[], { patch = (t) => t, balances, isCollapsed, saving }: RowOptions = {}): Row[] {
  const rows: Row[] = []
  for (const group of groups) {
    const tx = patch(group)
    const lines = (group.subtransactions ?? []).map(patch)
    const collapsed = tx.is_parent && !!isCollapsed?.(tx.id)
    rows.push({ kind: 'tx', tx, lines, balance: balances?.get(tx.id), saving, collapsed })
    if (tx.is_parent && !collapsed) {
      for (const line of lines) rows.push({ kind: 'tx', tx: line, parent: tx, saving })
      if (!saving) rows.push({ kind: 'foot', parent: tx, remaining: tx.amount - lines.reduce((s, l) => s + l.amount, 0) })
    }
  }
  return rows
}

// ---------- the table ----------

type Props = {
  spec: Spec
  onSort: (sort: Sort) => void
  /** Single-account view: no account column, and new transactions land in it. */
  account?: Account
  /** Show a running balance column (only possible in date order with nothing filtered). */
  showBalance: boolean
  /** Separate Payment and Deposit columns instead of one signed Amount. */
  splitAmount: boolean
  /** Whether splits start folded; each split can still be opened or folded on its own. */
  collapsed: boolean
  /** Whether the new-transaction row is open. */
  adding: boolean
  /** Bump to put the focus back in the new-transaction row's first cell (it may already be open). */
  addSignal?: number
  onAddingChange: (adding: boolean) => void
  onTag: (tag: string) => void
}

type Api = {
  edit: (id: string, field: Field) => void
  key: (e: KeyboardEvent, id: string, field: Field) => void
  move: (id: string, field: Field, move: Move) => void
  commit: (id: string, field: DataField, value: unknown) => void
  select: (id: string, on: boolean) => void
  toggleSplit: (id: string) => void
  createPayee: (name: string) => Promise<string>
  addLine: (parentId: string) => void
  removeLine: (id: string) => void
  distribute: (parentId: string) => void
  onTag: (tag: string) => void
}

export function TransactionTable({ spec, onSort, account, showBalance, splitAmount, collapsed, adding, addSignal = 0, onAddingChange, onTag }: Props) {
  const specKey = JSON.stringify(spec)
  const [pages, setPages] = useState(1)
  const [visible, setVisible] = useState<readonly [number, number]>([0, 0])
  const [seenKey, setSeenKey] = useState(specKey)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  if (seenKey !== specKey) {
    setSeenKey(specKey)
    setPages(1)
    setVisible([0, 0])
    setSelected(new Set())
  }
  const L = useLookups()
  const showAccount = !account
  const narrowed = spec.conditions.length > 0 || spec.search.trim() !== ''
  const running = showBalance && spec.sort.field === 'date' && !narrowed
  const results = useTransactionPages(spec, pages, visible, running)
  const loading = !results[0]?.data
  const isFetching = results.some((r) => r.isFetching)
  const full = (results[results.length - 1]?.data?.rows.length ?? 0) >= PAGE
  // Pages as one list. A page that was not refetched after an edit can repeat a row that moved; the first copy wins.
  const stamp = results.map((r) => r.dataUpdatedAt).join()
  const { groups, balances, pageStarts } = useMemo(() => {
    const seen = new Set<string>()
    const groups: Tx[] = []
    const balances = new Map<string, number>()
    const pageStarts: number[] = []
    for (const { data } of results) {
      pageStarts.push(groups.length)
      for (const row of data?.rows ?? []) {
        if (seen.has(row.id)) continue
        seen.add(row.id)
        groups.push(row)
      }
      for (const [id, balance] of Object.entries(data?.balances ?? {})) balances.set(id, balance)
    }
    return { groups, balances, pageStarts }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp])

  const [pending, setPending] = useState<ReadonlyMap<string, Partial<Tx>>>(new Map())
  const [added, setAdded] = useState<Tx[]>([]) // new transactions shown at once, until the engine's own copy arrives
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set()) // splits folded or opened against the `collapsed` default
  const [active, setActive] = useState<Active>(null)
  const [draft, setDraftState] = useState<Tx[] | null>(null)
  const [draftError, setDraftError] = useState('')
  const draftRef = useRef<Tx[] | null>(null)
  const ruleSplit = useRef(false) // the draft's split lines came from a rule and have not been touched, so rules may rebuild them
  const lastDate = useRef<string | null>(null)
  const shift = useRef(false)
  const anchor = useRef<string | null>(null)

  function setDraft(next: Tx[] | null, fromRules = false) {
    setDraftError('')
    ruleSplit.current = fromRules
    draftRef.current = next
    setDraftState(next)
  }
  const draftGeneration = useRef(0)
  const freshDraft = (): Tx[] => (draftGeneration.current++, [{ id: 'temp', date: lastDate.current ?? months.currentDay(), account: account?.id ?? '', amount: 0, cleared: false }])
  // The toolbar button owns `adding`; the draft follows it.
  if (adding && !draft) {
    setDraft(freshDraft())
    setDraftError('')
    setActive({ id: 'temp', field: account ? 'date' : 'account' })
  } else if (!adding && draft) setDraft(null)
  const [seenSignal, setSeenSignal] = useState(addSignal)
  if (seenSignal !== addSignal) {
    setSeenSignal(addSignal)
    if (draft) setActive({ id: 'temp', field: account ? 'date' : 'account' })
  }

  const flat = useMemo(() => ungroupTransactions(groups), [groups])
  // Scheduled transactions that have not happened yet sit on top, when the list is in its plain newest-first order.
  const plain = !narrowed && spec.sort.field === 'date' && spec.sort.dir === 'desc' && spec.scope !== 'uncategorized'
  const upcomingAccounts = useMemo(
    () => (!plain ? null : account ? [account.id] : L.accounts.filter((a) => !a.closed && (spec.scope === 'all' || (spec.scope === 'off-budget') === !!a.offbudget)).map((a) => a.id)),
    [plain, account, L.accounts, spec.scope],
  )
  const { data: upcoming } = useUpcoming(upcomingAccounts)
  const draftRows = useMemo(() => (draft ? buildRows([{ ...draft[0], subtransactions: draft.slice(1) }]) : []), [draft])
  const rows = useMemo(() => {
    const isCollapsed = (id: string) => collapsed !== toggled.has(id)
    const known = new Set(groups.map((g) => g.id))
    const fresh = added.filter((t) => !t.is_child && !known.has(t.id)).map((t) => ({ ...t, subtransactions: added.filter((c) => c.parent_id === t.id) }))
    // Upcoming rows carry the balance forward from the newest real transaction, oldest first, as Actual does.
    let projected = running && groups[0] ? balances.get(groups[0].id) : undefined
    const previews = [...(plain && groups.length ? (upcoming ?? []) : [])]
      .reverse()
      .map((item): Row => ({ kind: 'upcoming', item, balance: projected === undefined ? undefined : (projected += item.amount) }))
      .reverse()
    return [
      ...previews,
      ...buildRows(fresh, { saving: true, isCollapsed }),
      ...buildRows(groups, { patch: (t) => (pending.has(t.id) ? { ...t, ...pending.get(t.id) } : t), balances: running ? balances : null, isCollapsed }),
    ]
  }, [groups, balances, pending, added, running, upcoming, plain, collapsed, toggled])
  const topIds = useMemo(() => groups.map((g) => g.id), [groups])

  // ---- virtual rows on the page scroll ----
  const list = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState(0)
  const hasList = groups.length > 0 || !!draft
  useLayoutEffect(() => {
    // Where the list starts on the page; it moves whenever anything above it grows or shrinks (chips, banners, the new row).
    const measure = () => setOffset(list.current ? Math.round(list.current.getBoundingClientRect().top + window.scrollY) : 0)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(document.body)
    return () => observer.disconnect()
  }, [hasList])
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual hands out fresh functions each render; nothing here memoises on them
  const virtual = useWindowVirtualizer({ count: rows.length, estimateSize: () => ROW_H, overscan: 12, scrollMargin: offset })
  const items = virtual.getVirtualItems()
  const firstIndex = items[0]?.index ?? 0
  const lastIndex = items[items.length - 1]?.index ?? 0
  useEffect(() => {
    // Which pages the rows on screen come from (rows per transaction vary with splits, so go through the transaction).
    const groupAt = (rowIndex: number) => {
      for (let i = Math.min(rowIndex, rows.length - 1); i >= 0; i--) {
        const row = rows[i]
        if (row?.kind === 'tx' && !row.tx.is_child && !row.saving) return topIds.indexOf(row.tx.id)
      }
      return 0
    }
    const pageOf = (group: number) => Math.max(0, pageStarts.findLastIndex((start) => start <= group))
    const next: [number, number] = [pageOf(groupAt(firstIndex)), pageOf(groupAt(lastIndex))]
    setVisible((v) => (v[0] === next[0] && v[1] === next[1] ? v : next))
    if (full && !isFetching && lastIndex >= rows.length - 40) setPages((n) => n + 1)
  }, [full, isFetching, firstIndex, lastIndex, rows, topIds, pageStarts])

  // ---- everything rows call, reading the latest state through a ref so rows can stay memoised ----
  const state = { flat, rows, draftRows, L, showAccount, splitAmount, collapsed, selected, topIds, spec }
  const latest = useRef(state)
  latest.current = state

  // Focus a cell's resting state once React has rendered it (it does not exist while the cell is being edited).
  const wantFocus = useRef<string | null>(null)
  const [, setFocusTick] = useState(0)
  const focusCell = (id: string, field: string) => {
    wantFocus.current = `${id}:${field}`
    setFocusTick((t) => t + 1)
  }
  useLayoutEffect(() => {
    if (!wantFocus.current) return
    document.querySelector<HTMLElement>(`[data-cell="${wantFocus.current}"]`)?.focus()
    wantFocus.current = null
  })

  function target(id: string, field: Field, move: Move): Active | 'add' {
    const s = latest.current
    const nav = [...s.draftRows, ...s.rows].flatMap((r) => (r.kind === 'tx' && !r.saving ? [r.tx] : []))
    const i = nav.findIndex((t) => t.id === id)
    if (i < 0) return null
    const fields = (t: Tx) => fieldsOf(t, s.L, s.showAccount, s.splitAmount)
    const draftSide = isTemporaryId(id)
    const step = move === 'next' || move === 'down' ? 1 : -1
    if (move === 'next' || move === 'prev') {
      const own = fields(nav[i])
      const sibling = own[own.indexOf(field) + step]
      if (sibling) return { id, field: sibling }
      const other = nav[i + step]
      if (draftSide && (!other || !isTemporaryId(other.id))) return move === 'next' ? 'add' : null
      if (!other || isTemporaryId(other.id) !== draftSide) return null
      const theirs = fields(other)
      return { id: other.id, field: step > 0 ? theirs[0] : theirs[theirs.length - 1] }
    }
    for (let j = i + step; j >= 0 && j < nav.length && isTemporaryId(nav[j].id) === draftSide; j += step) {
      if (fields(nav[j]).includes(field)) return { id: nav[j].id, field }
    }
    return null
  }

  /**
   * Run the user's rules over the new transaction and take what they fill in: fields still empty and, when a rule splits
   * it, the split lines. Lines a rule made are rebuilt on each run (so they follow the amount) until one is edited by hand.
   */
  async function runRules() {
    const before = draftRef.current
    if (!before || (before.length > 1 && !ruleSplit.current)) return
    const { subtransactions: _s, error: _e, ...plainParent } = { ...before[0], is_parent: false }
    const parent = plainParent as Tx
    const generation = draftGeneration.current
    const after = await applyRules(parent).catch(() => null)
    const now = draftRef.current
    // Only for the same new transaction (not the next one, started while the rules ran), and only what the rules changed.
    if (!after || !now || generation !== draftGeneration.current || (now.length > 1 && !ruleSplit.current)) return
    const filled: Record<string, unknown> = { ...now[0] }
    let changed = false
    for (const key of ['payee', 'category', 'notes', 'amount', 'cleared', 'account'] as const) {
      const cur = filled[key]
      if (after[key] != null && after[key] !== parent[key] && (cur == null || cur === '' || cur === 0 || cur === false)) {
        filled[key] = after[key]
        changed = true
      }
    }
    if (after.is_parent && after.subtransactions?.length) {
      const top = { ...(filled as Tx), is_parent: true, category: noCategory }
      const lines = after.subtransactions.map((line, i) => makeChild(top, { amount: line.amount ?? 0, category: line.category ?? null, payee: line.payee ?? top.payee ?? null, notes: line.notes ?? null, sort_order: -(i + 1) }))
      return setDraft(ungroupTransaction(recalculateSplit({ ...top, subtransactions: lines })), true)
    }
    if (changed && now.length === 1) setDraft([filled as Tx])
  }

  function commitDraft(id: string, field: DataField, value: unknown) {
    const now = draftRef.current
    const tx = now?.find((t) => t.id === id)
    if (!now || !tx || field === 'reconciled') return
    setDraftError('')
    if (field === 'category' && value === 'split') return setDraft(splitTransaction(now, id, makeEmptySplitSubtransactions).data)
    const next = change(tx, field, value, latest.current.L)
    if (!next) return
    // Editing a line makes the split the user's own; editing the parent lets a rule-made split follow along.
    setDraft(updateTransaction(now, next).data, ruleSplit.current && !tx.is_child)
    if (!tx.is_child && field !== 'cleared') void runRules()
  }

  // A payee being created from the draft row: adding the transaction waits for it, so it cannot go in without its payee.
  const creating = useRef<Promise<unknown> | null>(null)

  function submitDraft() {
    if (creating.current) return void creating.current.then(submitDraft)
    const now = draftRef.current
    if (!now) return
    const [parent] = now
    const error = draftProblem(now)
    setDraftError(error)
    if (error) return setActive({ id: 'temp', field: !parent.account ? 'account' : latest.current.splitAmount ? 'payment' : 'amount' })
    // The row is free for the next transaction at once; the save follows. If it fails, the typed transaction comes back.
    lastDate.current = parent.date
    const next = [{ ...freshDraft()[0], account: parent.account }]
    setDraft(next)
    setActive({ id: 'temp', field: 'date' })
    const real = realizeTempTransactions(now)
    const ids = new Set(real.map((t) => t.id))
    setAdded((list) => [...real, ...list])
    addTransactions(real)
      .catch(() => draftRef.current === next && setDraft(now))
      .finally(() => setAdded((list) => list.filter((t) => !ids.has(t.id))))
  }

  async function save(tx: Tx, next: Tx, patch: Partial<Tx>) {
    setPending((p) => new Map(p).set(tx.id, { ...p.get(tx.id), ...patch }))
    try {
      await saveTransaction(latest.current.flat, next)
    } catch {
      /* mutate already showed the error */
    } finally {
      setPending((p) => {
        const m = new Map(p)
        m.delete(tx.id)
        return m
      })
    }
  }

  const api = useRef<Api>(null as unknown as Api)
  api.current = {
    edit: (id, field) => setActive({ id, field }),
    key(e, id, field) {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === ' ' && e.shiftKey) {
        // Shift+Space selects the row, as in a spreadsheet
        e.preventDefault()
        if (!isTemporaryId(id)) this.select(id, !latest.current.selected.has(id))
        return
      }
      const arrows: Record<string, Move> = { ArrowDown: 'down', ArrowUp: 'up', ArrowRight: 'next', ArrowLeft: 'prev' }
      if (e.key in arrows) {
        e.preventDefault()
        const t = target(id, field, arrows[e.key])
        if (t && t !== 'add') focusCell(t.id, t.field)
      } else if (e.key === 'Enter' || e.key === 'F2' || e.key === ' ') {
        e.preventDefault()
        setActive({ id, field })
      } else if (e.key.length === 1) {
        // Start typing to replace the value: the editor is mounted and focused before the browser inserts the character.
        flushSync(() => setActive({ id, field }))
      }
    },
    move(id, field, move) {
      if (move === 'none') return setActive((a) => (a?.id === id && a.field === field ? null : a))
      const stay = () => {
        setActive(null)
        focusCell(id, field)
      }
      if (move === 'stay') return stay()
      // In the new-transaction row Enter adds it, except in a picker, where Enter picks and moves on.
      const picker = field === 'payee' || field === 'category' || field === 'account'
      if (isTemporaryId(id) && move === 'down') {
        if (!picker) return submitDraft()
        move = 'next'
      }
      const t = target(id, field, move)
      if (t === 'add') {
        setActive(null)
        focusCell('temp', 'add')
      } else if (t) setActive(t)
      else stay()
    },
    commit(id, field, value) {
      if (isTemporaryId(id)) return commitDraft(id, field, value)
      const s = latest.current
      const tx = s.flat.find((t) => t.id === id)
      if (!tx) return
      void (async () => {
        const split = field === 'category' && value === 'split'
        const next = split ? null : change(tx, field, value, s.L)
        if (!split && !next) return
        if (tx.reconciled && (split || lockedFields.has(field)) && !(await confirmLocked())) return
        if (split) {
          if (s.collapsed) setToggled((set) => new Set(set).add(id)) // a split you just made opens, even when splits are folded
          return void splitExisting(s.flat, id).catch(() => {})
        }
        await save(tx, next!, { [field]: next![field as keyof Tx] })
      })()
    },
    select(id, on) {
      const s = latest.current
      const next = new Set(s.selected)
      const order = s.rows.flatMap((r) => (r.kind === 'tx' && !r.saving ? [r.tx.id] : []))
      const from = order.indexOf(anchor.current ?? '')
      const to = order.indexOf(id)
      const range = shift.current && from >= 0 && to >= 0 ? order.slice(Math.min(from, to), Math.max(from, to) + 1) : [id]
      for (const r of range) {
        if (on) next.add(r)
        else next.delete(r)
      }
      anchor.current = id
      setSelected(next)
    },
    toggleSplit(id) {
      setToggled((set) => {
        const next = new Set(set)
        if (!next.delete(id)) next.add(id)
        return next
      })
    },
    createPayee(name) {
      const created = send('payee-create', { name }).finally(() => void invalidateAll())
      const settled = created.then(
        () => {},
        () => void toast(`Could not create the payee ${name}`, { tone: 'error' }),
      ).finally(() => creating.current === settled && (creating.current = null))
      creating.current = settled
      return created
    },
    addLine(parentId) {
      if (isTemporaryId(parentId)) return draftRef.current && setDraft(addSplitTransaction(draftRef.current, parentId).data)
      void addSplitLine(latest.current.flat, parentId).catch(() => {})
    },
    removeLine(id) {
      if (isTemporaryId(id)) return draftRef.current && setDraft(deleteTransaction(draftRef.current, id).data)
      void deleteOne(latest.current.flat, id).catch(() => {})
    },
    distribute(parentId) {
      const now = draftRef.current
      if (isTemporaryId(parentId)) return now && setDraft(distribute(now, parentId).reduce((d, line) => updateTransaction(d, line).data, now))
      void saveDistribution(latest.current.flat, parentId).catch(() => {})
    },
    onTag,
  }

  async function toggleAll(on: boolean) {
    if (!on) return setSelected(new Set())
    try {
      setSelected(new Set(full || pages > 1 ? await fetchAllIds(spec) : topIds))
    } catch {
      toast('Could not select everything', { tone: 'error' })
    }
  }

  // Cmd/Ctrl+A selects every transaction in the view, unless the caret is in a text field or something is open on top.
  const toggleAllRef = useRef(toggleAll)
  useEffect(() => {
    toggleAllRef.current = toggleAll
  })
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'a' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return
      const t = e.target instanceof Element ? e.target : null
      if (t?.closest('input:not([type=checkbox]), textarea, select, [contenteditable], [role=dialog], [role=alertdialog], [role=menu], [role=listbox]')) return
      e.preventDefault()
      void toggleAllRef.current(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // First click sorts a column its natural way, the second flips it, the third goes back to newest first.
  function cycle(field: SortField) {
    const first = field === 'amount' ? 'desc' : 'asc'
    const { sort } = spec
    if (field === 'date') return onSort({ field, dir: sort.field === 'date' && sort.dir === 'desc' ? 'asc' : 'desc' })
    onSort(sort.field !== field ? { field, dir: first } : sort.dir === first ? { field, dir: first === 'asc' ? 'desc' : 'asc' } : defaultSort)
  }
  const sortHeader = (field: SortField, label: string, numeric?: boolean) => (
    <ColumnHeader numeric={numeric} sort={spec.sort.field === field ? spec.sort.dir : null} onSort={() => cycle(field)}>{label}</ColumnHeader>
  )
  // Payment and Deposit both sort by amount: largest payments first is ascending, largest deposits first is descending.
  const amountHeader = (label: string, first: 'asc' | 'desc') => (
    <ColumnHeader numeric sort={spec.sort.field === 'amount' && spec.sort.dir === first ? 'desc' : null} onSort={() => onSort(spec.sort.field === 'amount' && spec.sort.dir === first ? defaultSort : { field: 'amount', dir: first })}>{label}</ColumnHeader>
  )

  // Widths come from CSS variables so narrow windows can tighten them (see .table in the stylesheet).
  const columns = ['30px', 'var(--c-date)', showAccount && 'minmax(var(--c-account), 0.9fr)', 'minmax(var(--c-payee), 1.3fr)', 'minmax(var(--c-notes), 1.2fr)', 'minmax(var(--c-category), 1fr)', splitAmount ? 'var(--c-side) var(--c-side)' : 'var(--c-amount)', running && 'var(--c-balance)', '30px'].filter(Boolean).join(' ')
  const rowProps = { showAccount, showBalance: running, splitAmount, L, api }
  const loaded = useMemo(() => new Map(flat.map((t) => [t.id, t])), [flat])

  return (
    <>
      <Table columns={columns} aria-label="Transactions" className={styles.table}>
        <TableHeader>
          <div role="columnheader" className={styles.check}>
            <Checkbox aria-label="Select all transactions" isSelected={selected.size > 0 && selected.size >= topIds.length && !full} isIndeterminate={selected.size > 0 && (selected.size < topIds.length || full)} onChange={(on) => void toggleAll(on)} />
          </div>
          {sortHeader('date', 'Date')}
          {showAccount && sortHeader('account', 'Account')}
          {sortHeader('payee', 'Payee')}
          {sortHeader('notes', 'Notes')}
          {sortHeader('category', 'Category')}
          {splitAmount ? <>{amountHeader('Payment', 'asc')}{amountHeader('Deposit', 'desc')}</> : sortHeader('amount', 'Amount', true)}
          {running && <ColumnHeader numeric>Balance</ColumnHeader>}
          <div role="columnheader" className={styles.check}>
            <Tooltip label="Cleared"><button type="button" className={styles.headIcon} aria-label="Sort by cleared" onClick={() => cycle('cleared')}><Icon name="check" size={14} /></button></Tooltip>
          </div>
        </TableHeader>

        {draft && (
          <div role="rowgroup" className={styles.draft}>
            {draftRows.map((row) => (
              <TxRow key={row.kind === 'tx' ? row.tx.id : 'foot'} row={row} activeField={row.kind === 'tx' && active?.id === row.tx.id ? active.field : null} selected={false} draft {...rowProps} />
            ))}
            <div className={styles.draftActions}>
              <Button variant="accent" size="sm" data-cell="temp:add" onPress={() => void submitDraft()}><Icon name="plus" size={16} />Add</Button>
              <Button variant="quiet" size="sm" onPress={() => onAddingChange(false)}>Done</Button>
              {draftError ? <span className={styles.draftError} role="alert">{draftError}</span> : <span className={styles.hint}>Enter adds it and starts the next one. In the amount, + means money in.</span>}
            </div>
          </div>
        )}

        {loading ? (
          <div className={styles.loading}>{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} height={34} />)}</div>
        ) : !rows.length && !draft ? (
          narrowed ? (
            <EmptyState icon="search" title="Nothing matches">Try a payee, a category, a date, or an amount like 38.90. Or remove a filter.</EmptyState>
          ) : (
            <EmptyState icon="accounts" title="Nothing here yet" action={<Button variant="accent" onPress={() => onAddingChange(true)}><Icon name="plus" size={16} />Add transaction</Button>}>
              The first transaction lands right here.
            </EmptyState>
          )
        ) : (
          <div role="rowgroup" ref={list} className={styles.list} style={{ height: virtual.getTotalSize() }}>
            {items.map((item) => {
              const row = rows[item.index]
              if (!row) return null
              const id = row.kind === 'tx' ? row.tx.id : row.kind === 'upcoming' ? row.item.id : `${row.parent.id}:foot`
              return (
                <TxRow
                  key={id}
                  row={row}
                  top={item.start - offset}
                  activeField={row.kind === 'tx' && active?.id === row.tx.id ? active.field : null}
                  selected={row.kind === 'tx' && selected.has(row.tx.id)}
                  shiftRef={shift}
                  {...rowProps}
                />
              )
            })}
          </div>
        )}
        {!loading && full && <div className={styles.more} aria-live="polite">Loading more…</div>}
      </Table>
      {selected.size > 0 && <SelectionBar ids={selected} loaded={loaded} L={L} onDone={() => setSelected(new Set())} />}
    </>
  )
}

// ---------- one row ----------

type RowProps = {
  row: Row
  top?: number
  activeField: Field | null
  selected: boolean
  draft?: boolean
  showAccount: boolean
  showBalance: boolean
  splitAmount: boolean
  L: Lookups
  api: { current: Api }
  shiftRef?: { current: boolean }
}

const TxRow = memo(function TxRow({ row, top, activeField, selected, draft, showAccount, showBalance, splitAmount, L, api, shiftRef }: RowProps) {
  const style: CSSProperties | undefined = top === undefined ? undefined : { position: 'absolute', top: 0, left: 0, right: 0, height: ROW_H, transform: `translateY(${top}px)` }

  if (row.kind === 'foot') {
    const { parent, remaining } = row
    return (
      <div role="row" className={cx(styles.foot, draft && styles.inDraft)} style={style}>
        <Button variant="quiet" size="sm" onPress={() => api.current.addLine(parent.id)}><Icon name="plus" size={16} />Add split line</Button>
        {remaining !== 0 ? (
          <>
            <span className={styles.left} data-money>{money(remaining)} left to assign</span>
            <Button size="sm" onPress={() => api.current.distribute(parent.id)}>Distribute</Button>
          </>
        ) : (
          <span className={styles.hint}><Icon name="check" size={14} /> Split adds up</span>
        )}
      </div>
    )
  }

  if (row.kind === 'upcoming') {
    const { item } = row
    const to = L.transferAccount(item.payee)
    return (
      <TableRow style={style} className={cx(styles.row, styles.upcoming)}>
        <div role="cell" />
        <div role="cell" className={cx(styles.cell, styles.muted)}>{showDate(item.date)}</div>
        {showAccount && <div role="cell" className={cx(styles.cell, styles.clip)}>{L.account.get(item.account)?.name}</div>}
        <div role="cell" className={cx(styles.cell, styles.clip, styles.payee)}>{to ? to.name : (L.payee.get(item.payee)?.name ?? '')}</div>
        <div role="cell" className={styles.cell}>
          <Link to={`/schedules?id=${item.schedule}`} className={cx(styles.chip, styles[item.status])} aria-label={`Scheduled, ${item.status}. Open the schedule`}>
            <Icon name="schedules" size={12} /> {item.status === 'due' ? 'Due today' : item.status === 'missed' ? 'Missed' : 'Upcoming'}
          </Link>
        </div>
        <div role="cell" />
        {splitAmount ? (
          <>
            <div role="cell" className={cx(styles.cell, styles.numeric)}>{item.amount < 0 && <span data-money className={styles.amount}>{money(-item.amount)}</span>}</div>
            <div role="cell" className={cx(styles.cell, styles.numeric)}>{item.amount > 0 && <span data-money className={cx(styles.amount, styles.positive)}>{money(item.amount)}</span>}</div>
          </>
        ) : (
          <div role="cell" className={cx(styles.cell, styles.numeric)}><span data-money className={cx(styles.amount, item.amount > 0 && styles.positive)}>{money(item.amount, { sign: true })}</span></div>
        )}
        {showBalance && <div role="cell" className={cx(styles.cell, styles.numeric)}>{row.balance !== undefined && <span data-money className={cx(styles.balance, row.balance < 0 && styles.negative)}>{money(row.balance)}</span>}</div>}
        <div role="cell" />
      </TableRow>
    )
  }

  const { tx, parent } = row
  const child = !!tx.is_child
  const a = api.current
  const mode = categoryMode(tx, L)
  const transfer = L.transferAccount(tx.payee)
  const payeeName = transfer ? transfer.name : (L.payee.get(tx.payee ?? '')?.name ?? '')
  const category = L.category.get(tx.category ?? '')
  const name = payeeName || 'transaction'

  const cell = (field: Field, label: string, text: string, display: ReactNode, editor: () => ReactNode, opts: { numeric?: boolean; arrows?: boolean; after?: ReactNode } = {}) => (
    <div role="cell" className={cx(styles.cell, child && field === 'payee' && styles.indent)}>
      {activeField === field ? (
        <EditorShell arrows={opts.arrows} onMove={(m) => api.current.move(tx.id, field, m)}>{editor()}</EditorShell>
      ) : (
        <>
          <div role="button" tabIndex={0} data-cell={`${tx.id}:${field}`} aria-label={`${label}: ${text || 'empty'}. Edit`} className={cx(styles.value, opts.numeric && styles.numeric)} onClick={() => a.edit(tx.id, field)} onKeyDown={(e) => a.key(e, tx.id, field)}>
            {display}
          </div>
          {opts.after}
        </>
      )}
    </div>
  )
  const fixed = (content: ReactNode, className?: string) => <div role="cell" className={cx(styles.cell, styles.fixed, className)}>{content}</div>
  const commit = (field: DataField) => (value: unknown) => api.current.commit(tx.id, field, value)
  const left = tx.is_parent ? tx.amount - (row.lines ?? []).reduce((s, l) => s + l.amount, 0) : 0
  // One side of the Payment / Deposit pair. Typing in the empty side moves the amount over; a minus sign flips it back.
  const side = (field: 'payment' | 'deposit') => {
    const sign = field === 'payment' ? -1 : 1
    const held = tx.amount * sign > 0 ? tx.amount * sign : 0
    const text = held ? money(held) : ''
    return cell(
      field,
      field === 'payment' ? 'Payment' : 'Deposit',
      text,
      <span data-money className={cx(styles.amount, field === 'deposit' && styles.positive)}>{text}</span>,
      () => (
        <TextEditor
          numeric
          aria-label={field === 'payment' ? 'Payment' : 'Deposit'}
          placeholder="0.00"
          value={text}
          onCommit={(typed) => {
            const cents = typed.trim() === '' ? 0 : parseMoney(typed, held)
            if (cents === null) toast('That is not an amount', { tone: 'error' })
            else api.current.commit(tx.id, 'amount', sign * cents)
          }}
        />
      ),
      { numeric: true, arrows: true },
    )
  }

  return (
    <TableRow selected={selected} style={style} inert={row.saving || undefined} className={cx(styles.row, child && styles.child, tx.is_parent && styles.parent, row.collapsed && styles.folded, draft && styles.inDraft, row.saving && styles.saving)}>
      <div role="cell" className={cx(styles.check, styles.select)} onClickCapture={(e) => shiftRef && (shiftRef.current = e.shiftKey)}>
        {!draft && !row.saving && <Checkbox aria-label={child ? `Select split line ${name}` : `Select ${name}`} isSelected={selected} onChange={(on) => a.select(tx.id, on)} />}
      </div>

      {child ? <div role="cell" /> : cell('date', 'Date', showDate(tx.date), <span className={styles.muted}>{tx.date ? showDate(tx.date) : 'Date'}</span>, () => <DateInput variant="cell" aria-label="Date" value={tx.date || null} onChange={commit('date')} />)}

      {showAccount &&
        (child ? <div role="cell" /> : cell('account', 'Account', L.account.get(tx.account)?.name ?? '', L.account.get(tx.account)?.name ?? <span className={styles.placeholder}>Account</span>, () => <AccountPicker variant="cell" aria-label="Account" value={tx.account || null} onChange={commit('account')} />))}

      {cell(
        'payee',
        'Payee',
        payeeName,
        transfer ? (
          <span className={styles.payee}><Icon name="transfer" size={15} className={styles.muted} />{payeeName}</span>
        ) : payeeName ? (
          <span className={styles.payee}>{payeeName}</span>
        ) : tx.is_parent ? (
          <span className={styles.placeholder}>{sharedPayee(row.lines, L) ?? 'Several payees'}</span>
        ) : (
          <span className={styles.placeholder}>Payee</span>
        ),
        () => <PayeePicker variant="cell" aria-label="Payee" clearable value={tx.payee ?? null} onChange={commit('payee')} onCreate={(n) => api.current.createPayee(n)} />,
        {
          after: (
            <>
              {transfer && !draft && <Tooltip label={`Open ${transfer.name}`}><Link to={`/accounts/${transfer.id}`} className={styles.jump} aria-label={`Open ${transfer.name}, the other side of this transfer`}><Icon name="right" size={14} /></Link></Tooltip>}
              {tx.schedule && !child && <Tooltip label="From a schedule"><Link to={`/schedules?id=${tx.schedule}`} className={styles.jump} aria-label="Open the schedule this came from"><Icon name="schedules" size={14} /></Link></Tooltip>}
            </>
          ),
        },
      )}

      {cell('notes', 'Notes', tx.notes ?? '', <span className={styles.notes}>{tx.notes ? <Notes text={tx.notes} colors={L.tagColors} onTag={(t) => api.current.onTag(t)} /> : null}</span>, () => <TextEditor aria-label="Notes" placeholder="Notes" value={tx.notes ?? ''} onCommit={commit('notes')} />, { arrows: true })}

      {mode === 'edit'
        ? cell(
            'category',
            'Category',
            category?.name ?? 'none',
            category ? (
              <span className={styles.chip} style={category.color ? ({ '--g': category.color } as CSSProperties) : undefined}>{category.name}</span>
            ) : (
              <span className={cx(styles.chip, styles.todo)}>Categorise</span>
            ),
            () => <CategoryPicker variant="cell" aria-label="Category" clearable allowSplit={!child} month={tx.date ? months.monthFromDate(tx.date) : undefined} value={tx.category ?? null} onChange={commit('category')} />,
          )
        : mode === 'split' && !draft
          ? fixed(
              <button type="button" className={cx(styles.chip, styles.fold, left !== 0 && styles.unbalanced)} aria-expanded={!row.collapsed} aria-label={`Split into ${row.lines?.length ?? 0}${left !== 0 ? `, ${money(left)} left to assign` : ''}. ${row.collapsed ? 'Show' : 'Hide'} the lines`} onClick={() => a.toggleSplit(tx.id)}>
                Split{row.collapsed ? ` · ${row.lines?.length ?? 0}` : ''}<Icon name={row.collapsed ? 'right' : 'down'} size={12} />
              </button>,
            )
          : fixed(<span className={styles.chip}>{mode === 'split' ? 'Split' : mode === 'off' ? 'Off budget' : 'Transfer'}</span>)}

      {splitAmount ? <>{side('payment')}{side('deposit')}</> : cell(
        'amount',
        child ? 'Split amount' : 'Amount',
        money(tx.amount, { sign: true }),
        <span data-money className={cx(styles.amount, tx.amount > 0 && styles.positive, tx.amount === 0 && styles.zero)}>{money(tx.amount, { sign: true })}</span>,
        () => (
          <TextEditor
            numeric
            aria-label={child ? 'Split amount. Start with + for money in' : 'Amount. Start with + for money in'}
            placeholder="0.00"
            value={amountText(tx.amount)}
            onCommit={(text) => {
              const cents = parseAmount(text, tx.amount, (parent?.amount ?? 0) > 0 ? 1 : -1)
              if (cents === null) toast('That is not an amount', { tone: 'error' })
              else api.current.commit(tx.id, 'amount', cents)
            }}
          />
        ),
        { numeric: true, arrows: true },
      )}

      {showBalance && fixed(row.balance !== undefined && !child ? <span data-money className={cx(styles.balance, row.balance < 0 && styles.negative)}>{money(row.balance)}</span> : null, styles.numeric)}

      <div role="cell" className={styles.check}>
        {child ? (
          <Tooltip label="Remove this split line"><button type="button" className={styles.remove} aria-label={`Remove split line ${name}`} onClick={() => a.removeLine(tx.id)}><Icon name="close" size={14} /></button></Tooltip>
        ) : tx.reconciled ? (
          <Tooltip label="Reconciled. Click to unlock">
            <button
              type="button"
              className={cx(styles.clr, styles.locked)}
              aria-label={`${name} is reconciled. Unlock`}
              onClick={() => void confirm({ title: 'Unlock this transaction?', body: 'It was reconciled against a statement. Unlocking lets it change and be marked uncleared again.', confirmLabel: 'Unlock' }).then((ok) => ok && a.commit(tx.id, 'reconciled', false))}
            >
              <Icon name="lock" size={14} />
            </button>
          </Tooltip>
        ) : (
          <button type="button" className={styles.clr} aria-pressed={!!tx.cleared} aria-label={`${name} cleared`} onClick={() => a.commit(tx.id, 'cleared', !tx.cleared)}><Icon name="check" size={14} /></button>
        )}
      </div>
    </TableRow>
  )
})

/** The payee every line of a split shares, if they all do. */
function sharedPayee(lines: Tx[] | undefined, L: Lookups) {
  const first = lines?.[0]?.payee
  if (!first || !lines!.every((l) => l.payee === first)) return null
  return L.transferAccount(first)?.name ?? L.payee.get(first)?.name ?? null
}
