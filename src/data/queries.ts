import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { q } from '@actual-app/core/shared/query'
import type { AccountEntity } from '@actual-app/core/types/models'
import { send } from '../engine'
import { applyFormatPrefs } from '../format'

// Every read is one `useQuery` over one engine call. Keys are plain arrays; nobody invalidates
// them by name, because any change refetches everything (see client.ts).

export type Account = AccountEntity & {
  /** Sum of all transactions, integer cents. */
  balance: number
  /** 1-8: which gradient card palette this account wears (see `cardVars` in ui). */
  color: number
}

/**
 * The engine answers calls in the order they arrive. The shell's own queries are the slow ones on a big budget (a sum over
 * every transaction, every payee) and they are asked for first, so they wait one tick: whatever the screen itself needs
 * (a budget month, a page of transactions) is then answered before them, at start-up and after every edit.
 */
const afterScreen = <T,>(call: () => Promise<T>) => new Promise<void>((done) => setTimeout(done)).then(call)

async function fetchAccounts(): Promise<Account[]> {
  const [accounts, { data }] = await Promise.all([
    send('accounts-get'),
    afterScreen(() => send('query', q('transactions').groupBy('account').select(['account', { balance: { $sum: '$amount' } }]).serialize()) as Promise<{
      data: { account: string; balance: number }[]
    }>),
  ])
  const balances = new Map(data.map((r) => [r.account, r.balance]))
  // ponytail: colour follows list position, so it shifts if accounts are reordered. Persist a colour per account if that bothers people.
  return accounts.map((a, i) => ({ ...a, balance: balances.get(a.id) ?? 0, color: (i % 8) + 1 }))
}

/** All accounts (open and closed, on and off budget) in sidebar order, with balances. */
export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: fetchAccounts })

/** `{ grouped, list }`: category groups with their categories, and the flat category list. */
export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: () => send('get-categories') })

export const usePayees = () => useQuery({ queryKey: ['payees'], queryFn: () => afterScreen(() => send('payees-get')) })

async function fetchPrefs() {
  const prefs = await send('preferences/get')
  applyFormatPrefs(prefs) // format.ts reads these, so they are in place before anything renders money
  return prefs
}

/** Synced preferences of the open budget (number format, date format, budget type, ...). */
export const usePrefs = () => useQuery({ queryKey: ['prefs'], queryFn: fetchPrefs })

export type BudgetCategory = {
  id: string
  name: string
  hidden: boolean
  is_income: boolean
  group_id: string
  /** Expense categories. `spent` is negative when money went out. */
  budgeted?: number
  spent?: number
  balance?: number
  carryover?: boolean
  /** Income categories. */
  received?: number
}
export type BudgetGroup = Omit<BudgetCategory, 'group_id' | 'carryover'> & { categories: BudgetCategory[] }
type RawMonth = Awaited<ReturnType<typeof fetchRawMonth>>
export type BudgetMonth = Omit<RawMonth, 'categoryGroups'> & { categoryGroups: BudgetGroup[] }

const fetchRawMonth = (month: string) => send('api/budget-month', { month })

/** Everything the envelope budget shows for one month (`'2026-11'`): totals, groups, categories. */
export const useBudgetMonth = (month: string, opts: { enabled?: boolean } = {}) =>
  useQuery({
    ...opts,
    queryKey: ['budget-month', month],
    queryFn: () => fetchRawMonth(month) as unknown as Promise<BudgetMonth>, // the engine types its groups as loose records
    placeholderData: keepPreviousData, // keep the last month on screen while the next one loads
  })

/** Months that have a budget sheet, oldest first. The month switcher stays inside these. */
export const useBudgetMonths = () => useQuery({ queryKey: ['budget-months'], queryFn: () => send('api/budget-months') })
