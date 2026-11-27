import type { Lookups } from './lookups'
import type { Tx } from './queries'
import { confirm } from '../../ui'

// The rules for changing one field of a transaction, shared by the desktop table and the phone editor.

export type DataField = 'date' | 'account' | 'payee' | 'notes' | 'category' | 'amount' | 'cleared' | 'reconciled'
export const noCategory = null as unknown as undefined // the engine clears a field with null; the entity type only allows undefined

/** Why a transaction's category cell is what it is. Only `edit` can be changed. */
export function categoryMode(tx: Tx, L: Lookups): 'split' | 'off' | 'transfer' | 'edit' {
  if (tx.is_parent) return 'split'
  if (L.account.get(tx.account)?.offbudget) return 'off'
  const to = L.transferAccount(tx.payee)
  return to && !to.offbudget ? 'transfer' : 'edit'
}

/** Apply a cell edit to a transaction. Returns null when nothing would change (or the value is not allowed). */
export function change(tx: Tx, field: DataField, value: unknown, L: Lookups): Tx | null {
  switch (field) {
    case 'date':
      return typeof value === 'string' && value !== tx.date ? { ...tx, date: value } : null
    case 'account':
      if (typeof value !== 'string' || value === tx.account) return null
      return { ...tx, account: value, ...(L.account.get(value)?.offbudget ? { category: noCategory } : null) }
    case 'payee':
      return (value ?? null) === (tx.payee ?? null) ? null : { ...tx, payee: (value as string | null) ?? null }
    case 'notes':
      return (value || '') === (tx.notes ?? '') ? null : { ...tx, notes: (value as string) || (null as unknown as undefined) }
    case 'category':
      return (value ?? null) === (tx.category ?? null) ? null : { ...tx, category: (value as string | null) ?? noCategory }
    case 'amount':
      return typeof value !== 'number' || value === tx.amount ? null : { ...tx, amount: value }
    default:
      return !!value === !!tx[field] ? null : { ...tx, [field]: !!value }
  }
}

export const lockedFields = new Set<string>(['date', 'account', 'payee', 'amount'])
export const confirmLocked = () =>
  confirm({ title: 'Change a reconciled transaction?', body: 'This transaction is locked because it was reconciled against a statement. Changing it can make your reconciled balance stop matching the bank.', confirmLabel: 'Change it anyway', danger: true })

