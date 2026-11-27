import { createElement, useState } from 'react'
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { q } from '@actual-app/core/shared/query'
import type { CategoryEntity, CategoryGroupEntity } from '@actual-app/core/types/models'
import { mutate, queryClient } from '../../data'
import { send } from '../../engine'
import { money } from '../../format'
import { toast } from '../../ui'
import type { ComboGroup } from '../../ui'

export type Category = CategoryEntity
export type Group = CategoryGroupEntity

/** One month's budget spreadsheet: raw engine cells by name (`budget-<id>`, `leftover-<id>`, `to-budget`, ...). */
export type Sheet = { month: string; cells: Map<string, unknown> }

async function fetchSheet(month: string, tracking: boolean): Promise<Sheet> {
  const raw = await send(tracking ? 'tracking-budget-month' : 'envelope-budget-month', { month })
  const cells = new Map<string, unknown>(raw.map((c) => [c.name.slice(c.name.indexOf('!') + 1), c.value]))
  return { month, cells }
}

/** A numeric cell, 0 when empty or missing. */
export function num(sheet: Sheet | undefined, cell: string) {
  const v = sheet?.cells.get(cell)
  return typeof v === 'number' ? v : 0
}
export const flag = (sheet: Sheet | undefined, cell: string) => sheet?.cells.get(cell) === true

/** The sheets for several months at once. An entry may briefly hold the previously shown month while its own loads: check `.month`. */
export const useSheets = (months: string[], tracking: boolean, enabled: boolean) =>
  useQueries({
    queries: months.map((month) => ({ queryKey: ['budget-sheet', month, tracking], queryFn: () => fetchSheet(month, tracking), placeholderData: keepPreviousData, enabled })),
  })

/** Load months ahead of time (the ones a step left or right would show), so stepping to them has the numbers on the first frame. */
export const prefetchSheets = (months: string[], tracking: boolean) =>
  months.forEach((month) => void queryClient.prefetchQuery({ queryKey: ['budget-sheet', month, tracking], queryFn: () => fetchSheet(month, tracking) }))

/** Every note in the budget by id: a category id, a group id, or `budget-2026-11` for a month. */
export const useNotes = () =>
  useQuery({
    queryKey: ['notes'],
    queryFn: async () => {
      const { data } = (await send('query', q('notes').select('*').serialize())) as { data: { id: string; note: string | null }[] }
      return new Map(data.map((n) => [n.id, n.note ?? '']))
    },
  })

/** Per-device UI state that survives reloads (what Actual keeps in local prefs). */
export function useStored<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })
  const save = (next: T) => {
    set(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* private window: keep it for this session only */
    }
  }
  return [value, save] as const
}

/** Everything the table and its popovers need to know about what is on screen. */
export type View = {
  /** Months shown, focused month first. */
  months: string[]
  sheets: (Sheet | undefined)[]
  tracking: boolean
  showHidden: boolean
  groups: Group[]
  notes: Map<string, string>
  currency: string
  templates: boolean
  /** The automations editor (Actual's `goalTemplatesUIEnabled` flag). */
  automations: boolean
}

/** An amount that privacy mode blurs, for places that take a node (picker hints). */
const masked = (cents: number) => createElement('span', { 'data-money': '' }, money(cents))

/** Expense categories as picker options with this month's balances, optionally led by To Budget. */
export function targets(view: View, sheet: Sheet | undefined, opts: { toBudget?: boolean; income?: boolean; exclude?: string[]; funded?: boolean } = {}): ComboGroup[] {
  const has = (cell: string) => !opts.funded || num(sheet, cell) > 0
  const groups: ComboGroup[] = view.groups
    .filter((g) => !!g.is_income === !!opts.income && !g.hidden)
    .map((g) => ({
      title: g.name,
      items: (g.categories ?? [])
        .filter((c) => !c.hidden && !opts.exclude?.includes(c.id) && has(`leftover-${c.id}`))
        .map((c) => ({ id: c.id, label: c.name, hint: opts.income || view.tracking ? undefined : masked(num(sheet, `leftover-${c.id}`)) })),
    }))
  if (opts.toBudget && has('to-budget')) groups.unshift({ title: 'Unassigned', items: [{ id: 'to-budget', label: 'To Budget', hint: masked(num(sheet, 'to-budget')) }] })
  return groups
}

/** Link to the transactions of one category in one month (the accounts feature owns that screen). */
export const transactionsHref = (month: string, category: string) =>
  `/accounts?filters=${encodeURIComponent(
    JSON.stringify([
      { field: 'category', op: 'is', value: category },
      { field: 'date', op: 'is', value: month, options: { month: true } },
    ]),
  )}`

/** Fire a mutation from an event handler: `mutate` already toasts the failure. */
export const run = (p: Promise<unknown>) => void p.catch(() => {})


const templateText: Record<string, string> = {
  'templates-up-to-date': 'Everything is already budgeted the way the templates say',
  'template-errors': 'Some templates could not be read',
  'templates-applied': 'Budget templates applied',
  'templates-check-passed': 'All templates look good',
  'cleanup-no-funds': 'Nothing left over to clean up',
  'cleanup-up-to-date': 'Already tidy: nothing to move',
  'cleanup-applied': 'End of month cleanup done',
  'cleanup-applied-with-errors': 'Cleanup done, but some templates could not be read',
}
/** Tell the user what a goal template run did. */
export function templateToast(n: { type?: string; message: string; pre?: string }) {
  toast([templateText[n.message] ?? n.message, n.pre].filter(Boolean).join('. '), n.type === 'error' ? { tone: 'error' } : undefined)
}

/** The ways to fill in a budgeted amount without typing. Shared by the desktop caret menu and the phone's amount sheet. */
export function budgetActions({ view, month, category: c }: { view: View; month: string; category: Category }): { label: string; icon?: 'sparkle'; run: () => void }[] {
  const average = (N: number) => run(mutate('budget/set-n-month-avg', { month, N, category: c.id }))
  return [
    { label: "Copy last month's budget", run: () => run(mutate('budget/copy-single-month', { month, category: c.id })) },
    { label: 'Set to 3 month average', run: () => average(3) },
    { label: 'Set to 6 month average', run: () => average(6) },
    { label: 'Set to yearly average', run: () => average(12) },
    { label: 'Set to zero', run: () => run(mutate('budget/budget-amount', { month, category: c.id, amount: 0 })) },
    { label: 'Repeat until the end of the year', run: () => run(mutate('budget/copy-until-year-end', { month, category: c.id })) },
    ...(view.templates ? [{ label: 'Apply budget template', icon: 'sparkle' as const, run: () => run(mutate('budget/apply-single-template', { month, category: c.id }).then(templateToast)) }] : []),
  ]
}
