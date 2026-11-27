import { useQuery } from '@tanstack/react-query'
import { send } from '../engine'
import { dismissNotice } from '../ui/notify'
import { queryClient, quietly } from './client'
import { restoreServer } from './server'
import { startSync } from './sync'

const KEY = ['budget-file']
const LAST = 'lastBudgetId'

async function loadOpenBudget() {
  await restoreServer() // the server address must be in place before a synced file opens
  let prefs = await send('load-prefs')
  const last = localStorage.getItem(LAST)
  // Reopen the last budget after a page reload, so a refresh does not drop you at the picker.
  if (!prefs && last) {
    const res = await quietly(send('load-budget', { id: last })).catch(() => ({ error: 'failed' }))
    if (res && 'error' in res && res.error) localStorage.removeItem(LAST)
    else {
      prefs = await send('load-prefs')
      void startSync()
    }
  }
  return prefs ?? null
}

/** The open budget file's metadata (`id`, `budgetName`, ...), or `null` when no budget is open. */
export const useBudgetFile = () => useQuery({ queryKey: KEY, queryFn: loadOpenBudget })

/** Budget files stored in this browser. */
export const useBudgets = () => useQuery({ queryKey: ['budgets'], queryFn: () => send('get-budgets') })

/** Opening or closing swaps the whole dataset: drop everything cached and re-read which file is open. Call after any engine call that loads or closes a budget. */
export async function switched() {
  for (const id of ['import-result', 'bank-sync*', 'orphaned-payees']) dismissNotice(id) // their actions belong to the budget that was open
  const prefs = await send('load-prefs')
  if (prefs?.id) localStorage.setItem(LAST, prefs.id)
  else localStorage.removeItem(LAST)
  if (prefs?.id) void startSync()
  queryClient.setQueryData(KEY, prefs ?? null) // flips the gate, unmounting the previous screen
  await new Promise((done) => setTimeout(done)) // let it unmount, so the old screen's queries are not refetched against the new (or closed) file
  queryClient.removeQueries({ type: 'inactive' })
  await queryClient.invalidateQueries()
}

function check(res: unknown) {
  if (res && typeof res === 'object' && 'error' in res && res.error) throw new Error(`Could not open the budget (${String(res.error)})`)
}

export async function openBudget(id: string) {
  check(await send('load-budget', { id }))
  await switched()
}
export async function createBudget(budgetName?: string) {
  check(await send('create-budget', { budgetName }))
  await switched()
}
export async function createDemoBudget() {
  check(await send('create-demo-budget'))
  await switched()
}
export async function closeBudget() {
  await send('close-budget')
  await switched()
}
