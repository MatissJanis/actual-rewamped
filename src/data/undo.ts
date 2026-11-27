import { listen, send } from '../engine'
import { toast } from '../ui/toast'
import { invalidateAll } from './client'

// What the engine's tables are called in plain words, for the toast.
const names: Record<string, string> = {
  transactions: 'transaction change', accounts: 'account change', categories: 'category change', category_groups: 'category group change',
  category_mapping: 'category change', payees: 'payee change', payee_mapping: 'payee change', rules: 'rule change', schedules: 'schedule change',
  schedules_next_date: 'schedule change', zero_budgets: 'budget change', reflect_budgets: 'budget change', zero_budget_months: 'budget change',
  notes: 'note', preferences: 'setting change', transaction_filters: 'filter change', custom_reports: 'report change', dashboard: 'dashboard change', tags: 'tag change',
}

let running = false
/** True while an undo or redo is being applied; a failure in there is reported by the undo toast, not as an engine crash. */
export const isUndoing = () => running

let tables: string[] | null = null
listen('undo-event', (e) => void (tables = e.tables))

async function step(kind: 'undo' | 'redo') {
  tables = null
  running = true
  try {
    await send(kind)
  } catch {
    setTimeout(() => (running = false), 300) // the engine's error event trails the rejection

    // the engine cannot reverse a few things, e.g. a setting that was set for the very first time
    return toast(`That change cannot be ${kind === 'undo' ? 'undone' : 'redone'}`, { tone: 'error' })
  }
  running = false
  const done = tables as string[] | null // the engine pushes `undo-event` before it answers
  if (!done) return toast(`Nothing to ${kind}`)
  const what = [...new Set(done.map((t) => names[t] ?? 'change'))]
  toast(`${kind === 'undo' ? 'Undid' : 'Redid'} ${what.length === 1 ? what[0] : `${what.length} changes`}`)
  await invalidateAll()
}

/** Step back through the engine's history of changes, with a toast that says what moved. */
export const undo = () => step('undo')
export const redo = () => step('redo')

const isTextEntry = (el: Element | null) => el instanceof HTMLElement && (el.isContentEditable || el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'range'].includes(el.type)))

/** Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z (or Ctrl+Y). Left alone while typing, so text fields keep their own undo. */
export function onUndoKey(e: KeyboardEvent) {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || isTextEntry(document.activeElement)) return
  const key = e.key.toLowerCase()
  const kind = key === 'z' ? (e.shiftKey ? 'redo' : 'undo') : key === 'y' && !e.shiftKey ? 'redo' : null
  if (!kind) return
  e.preventDefault()
  void step(kind)
}
