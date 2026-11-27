import { q } from '@actual-app/core/shared/query'
import {
  addSplitTransaction,
  deleteTransaction,
  makeEmptySplitSubtransactions,
  realizeTempTransactions,
  splitTransaction,
  ungroupTransaction,
  ungroupTransactions,
  updateTransaction,
} from '@actual-app/core/shared/transactions'
import { validForTransfer } from '@actual-app/core/shared/transfer'
import { applyChanges, applyFindReplace, diffItems } from '@actual-app/core/shared/util'
import type { Diff } from '@actual-app/core/shared/util'
import type { Handlers } from '@actual-app/core/types/handlers'
import type { SyncedPrefs } from '@actual-app/core/types/prefs'
import { mutate, queryClient } from '../../data'
import type { Account } from '../../data'
import { send } from '../../engine'
import { months } from '../../format'
import { parseAmount } from './amount'
import { countReconciled, fetchByIds } from './queries'

export { countReconciled }
import type { Tx } from './queries'

// Every write here goes through Actual's own split / transfer helpers and `transactions-batch-update`,
// the same path the official client uses. Nothing computes a diff by hand.

type TxDiff = Diff<Tx>
const empty = (): TxDiff => ({ added: [], deleted: [], updated: [] })
const isEmpty = (d: TxDiff) => !d.added.length && !d.deleted.length && !d.updated.length

const learnCategories = () => String(queryClient.getQueryData<SyncedPrefs>(['prefs'])?.['learn-categories'] ?? 'true') === 'true'

/** Send a diff to the engine. `learn` lets category edits teach the payee rules, as in Actual. */
async function send_(diff: TxDiff, opts: { learn?: boolean; runTransfers?: boolean } = {}) {
  if (isEmpty(diff)) return
  await mutate('transactions-batch-update', {
    ...(diff as Parameters<Handlers['transactions-batch-update']>[0]),
    learnCategories: opts.learn ? learnCategories() : false,
    ...(opts.runTransfers === false ? { runTransfers: false } : null),
  })
}

/** Save one edited transaction (a parent, a split line or a plain one). `rows` is the flat, ungrouped list it lives in. */
export function saveTransaction(rows: Tx[], changed: Tx) {
  const { diff } = updateTransaction(rows, changed)
  // Keep it on top of its new day, as Actual does.
  if (diff.updated[0]?.date) diff.updated[0] = { ...diff.updated[0], sort_order: Date.now() }
  return send_(diff, { learn: true })
}

/**
 * Save a transaction that was edited as a whole (the phone editor works on a copy of the transaction and its split lines):
 * whatever differs between `before` and `after` goes to the engine in one step.
 */
export function saveEdited(before: Tx[], after: Tx[]) {
  const moved = before[0]?.date !== after[0]?.date
  return send_(diffItems(before, moved ? [{ ...after[0], sort_order: Date.now() }, ...after.slice(1)] : after) as TxDiff, { learn: true })
}

/** Why a new transaction (parent first, then its split lines) cannot be added yet, or '' when it can. */
export function draftProblem([parent, ...lines]: Tx[]) {
  const left = parent.amount - lines.reduce((s, l) => s + l.amount, 0)
  return !parent.account ? 'Pick an account first' : !parent.date ? 'Pick a date first' : parent.is_parent && left !== 0 ? 'The split lines must add up to the total first' : ''
}

export const splitExisting = (rows: Tx[], id: string) => send_(splitTransaction(rows, id, makeEmptySplitSubtransactions).diff, { learn: true })
export const addSplitLine = (rows: Tx[], parentId: string) => send_(addSplitTransaction(rows, parentId).diff, { learn: true })
/** Deletes a transaction; deleting the last split line turns the parent back into a plain transaction. */
export const deleteOne = (rows: Tx[], id: string) => send_(deleteTransaction(rows, id).diff)

/**
 * Share what is left of a split between its lines that are still zero (Actual's "distribute").
 * Returns the changed lines; the caller saves them (existing) or keeps them (the new-transaction draft).
 */
export function distribute(rows: Tx[], parentId: string): Tx[] {
  const parent = rows.find((t) => t.id === parentId)
  const lines = rows.filter((t) => t.parent_id === parentId)
  const blank = lines.filter((t) => t.amount === 0)
  if (!parent || !blank.length) return []
  const remaining = parent.amount - lines.reduce((s, t) => s + t.amount, 0)
  const each = Math.floor(remaining / blank.length)
  let extra = remaining - each * blank.length
  return blank.map((t) => ({ ...t, amount: each + (extra-- > 0 ? 1 : 0) }))
}

export async function saveDistribution(rows: Tx[], parentId: string) {
  let list = rows
  const diff = empty()
  for (const line of distribute(rows, parentId)) {
    const step = updateTransaction(list, line)
    list = step.data
    diff.updated.push(...step.diff.updated)
  }
  await send_(diff)
}

/** Add new transactions that already have their real ids (`realizeTempTransactions` over the draft row). */
export const addTransactions = (added: Tx[]) => send_({ ...empty(), added }, { learn: true })

/** What the user's rules would make of this transaction. The caller decides what to take from it. */
export const applyRules = (tx: Tx) => send('rules-run', { transaction: tx })

// ---- selection actions (ids are top-level transactions) ----

/**
 * Run `change` over each selected transaction through `updateTransaction`, so split lines follow their parent.
 * Each split is worked on by itself, which keeps a selection of a whole account linear.
 */
async function editEach(ids: string[], change: (t: Tx) => Tx | null, opts: { learn?: boolean } = {}) {
  const wanted = new Set(ids)
  const diff = empty()
  for (const group of await fetchByIds(ids)) {
    let list = ungroupTransaction(group)
    for (const id of list.map((t) => t.id)) {
      const t = list.find((x) => x.id === id)
      const next = t && wanted.has(id) ? change(t) : null
      if (!next) continue
      const step = updateTransaction(list, next)
      list = step.data
      diff.updated.push(...step.diff.updated)
      diff.added.push(...step.diff.added)
      diff.deleted.push(...step.diff.deleted)
    }
  }
  await send_(diff, opts)
  return diff.updated.length
}

export type BulkField = 'date' | 'payee' | 'notes' | 'category' | 'account' | 'cleared' | 'amount'
export type NotesMode = 'replace' | 'prepend' | 'append' | 'findAndReplace'
type BulkContext = {
  accounts: Account[]
  transferAccount: (payee: string | null | undefined) => Account | undefined
  notesMode?: NotesMode
  /** For `findAndReplace`: what to look for (the value is what replaces it). */
  find?: string
  useRegex?: boolean
}

/**
 * Set one field on many transactions (split lines included when they are selected). Follows the official client:
 * cleared never touches reconciled ones, moving account drops the reconciled lock. Categories are skipped where a
 * transaction cannot have one (split parents, off budget accounts, transfers inside the budget). An amount is typed text,
 * read per transaction by the same rule as the amount cell: no sign keeps each one's direction.
 */
export function bulkEdit(ids: string[], field: BulkField, value: string | boolean | null, ctx: BulkContext) {
  const offBudget = (id: string) => !!ctx.accounts.find((a) => a.id === id)?.offbudget
  return editEach(ids, (t) => {
    if (field === 'cleared') return t.reconciled ? null : { ...t, cleared: value as boolean }
    if (field === 'notes') {
      const text = (value as string | null) ?? ''
      const old = t.notes ?? ''
      const notes = ctx.notesMode === 'prepend' ? `${text}${old}` : ctx.notesMode === 'append' ? `${old}${text}` : ctx.notesMode === 'findAndReplace' ? applyFindReplace(old, ctx.find ?? '', text, !!ctx.useRegex) : text
      return notes === old ? null : { ...t, notes }
    }
    if (field === 'category') {
      const to = ctx.transferAccount(t.payee)
      if (t.is_parent || offBudget(t.account) || (to && !to.offbudget)) return null
      return { ...t, category: (value as string | null) ?? (null as unknown as undefined) }
    }
    if (field === 'amount') {
      const amount = parseAmount(String(value ?? ''), t.amount)
      return amount === null || amount === t.amount ? null : { ...t, amount }
    }
    if (field === 'account') return t.is_child || t.account === value ? null : { ...t, account: value as string, reconciled: false }
    if (field === 'date') return t.is_child ? null : { ...t, date: value as string }
    return { ...t, payee: value as string | null }
  }, { learn: field === 'category' })
}

/** Delete the selected transactions. A selected split line is removed from its split (official `onBatchDelete`). */
export async function bulkDelete(ids: string[]) {
  const wanted = new Set(ids)
  const diff = empty()
  for (const group of await fetchByIds(ids)) {
    let list = ungroupTransaction(group)
    for (const t of [...list]) {
      if (!wanted.has(t.id) || (t.parent_id && wanted.has(t.parent_id)) || !list.some((x) => x.id === t.id)) continue
      const step = deleteTransaction(list, t.id)
      list = step.data
      diff.deleted.push(...step.diff.deleted)
      diff.updated.push(...step.diff.updated)
    }
  }
  await send_(diff)
}

/**
 * Run the user's rules over existing transactions and save what they change (official "Run rules").
 * ponytail: a split parent is left alone; re-running a split rule over it would build its lines a second time.
 */
export async function runRulesOn(ids: string[]) {
  const list = ungroupTransactions(await fetchByIds(ids))
  const wanted = new Set(ids)
  const diff = empty()
  const errors: string[] = []
  for (const t of list) {
    if (!wanted.has(t.id) || t.is_parent) continue
    const after = await send('rules-run', { transaction: t })
    if (!after) continue
    errors.push(...(after._ruleErrors ?? []))
    // The engine hands back its working copy, with helper fields (`_account`, `_category_name`, ...) that are not columns.
    const real = (x: Tx) => Object.fromEntries(Object.entries(x).filter(([key]) => !key.startsWith('_'))) as Tx
    const step = diffItems([t], ungroupTransaction({ ...real(after), subtransactions: after.subtransactions?.map(real) }))
    diff.added.push(...step.added)
    diff.updated.push(...step.updated)
    diff.deleted.push(...step.deleted)
  }
  await send_(diff, { learn: false })
  return { changed: diff.updated.length + diff.added.length, errors }
}

/** Copies come back uncleared and unlocked, with fresh ids; a copied transfer gets its own counterpart from the engine. */
export async function bulkDuplicate(ids: string[]) {
  const added = (await fetchByIds(ids)).flatMap((t) =>
    realizeTempTransactions(ungroupTransaction(t)).map(({ transfer_id: _t, imported_id: _i, ...copy }) => ({ ...copy, cleared: false, reconciled: false }) as Tx),
  )
  await send_({ ...empty(), added })
}

export const bulkSchedule = (ids: string[], schedule: string | null) =>
  send_({ ...empty(), updated: ids.map((id) => ({ id, schedule }) as unknown as Tx) })

/** Two selected transactions in different accounts whose amounts cancel out can become one transfer. */
export const canTransfer = (a: Tx, b: Tx) => !a.is_parent && !b.is_parent && validForTransfer(a, b)

/** Link two existing transactions as a transfer (official `onSetTransfer`). */
export async function makeTransfer(ids: [string, string], payees: { id: string; transfer_acct?: string | null }[], accounts: Account[]) {
  const { data } = (await send('query', q('transactions').filter({ id: { $oneof: ids } }).select('*').serialize())) as { data: Tx[] }
  const [from, to] = data
  if (data.length !== 2 || !validForTransfer(from, to)) throw new Error('These two cannot be a transfer')
  const payeeFor = (account: string) => payees.find((p) => p.transfer_acct === account)?.id
  const off = (account: string) => !!accounts.find((a) => a.id === account)?.offbudget
  // A category only means something when money crosses the edge of the budget.
  const clear = off(from.account) === off(to.account) ? { category: null as unknown as undefined } : null
  const fromPayee = payeeFor(from.account)
  const toPayee = payeeFor(to.account)
  if (!fromPayee || !toPayee) throw new Error('Transfer payee missing for one of the accounts')
  const updated = [
    { ...from, ...clear, payee: toPayee, transfer_id: to.id },
    { ...to, ...clear, payee: fromPayee, transfer_id: from.id },
  ]
  await send_({ ...empty(), updated }, { runTransfers: false })
}

export const mergeTwo = (ids: [string, string]) => mutate('transactions-merge', ids.map((id) => ({ id })))

// ---- reconciliation (official `reconciliation.ts`) ----

export const clearedBalance = async (account: string) =>
  ((await send('query', q('transactions').filter({ cleared: true, account }).calculate({ $sum: '$amount' }).serialize())) as { data: number | null }).data ?? 0

/** A cleared adjustment that brings the cleared balance up to the statement. */
export async function createReconciliationTransaction(account: string, amount: number) {
  const [tx] = realizeTempTransactions([{ id: 'temp', account, cleared: true, reconciled: false, amount, date: months.currentDay(), notes: 'Reconciliation balance adjustment' }])
  await send_({ ...empty(), added: [await send('rules-run', { transaction: tx })] })
}

/** Lock every cleared transaction of the account, but only when the cleared balance matches the statement. */
export async function finishReconciliation(account: string, statement: number) {
  if ((await clearedBalance(account)) !== statement) return false
  const rows = (
    (await send('query', q('transactions').filter({ cleared: true, reconciled: false, account }).select('*').options({ splits: 'grouped' }).serialize())) as { data: Tx[] }
  ).data
  let list = ungroupTransactions(rows)
  const diff = empty()
  for (const t of list) {
    const step = updateTransaction(list, { ...t, reconciled: true })
    list = applyChanges(step.diff, list) as Tx[]
    diff.updated.push(...step.diff.updated)
  }
  await send_(diff)
  await mutate('account-update', { id: account, last_reconciled: Date.now().toString() })
  return true
}
