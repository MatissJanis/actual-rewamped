import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { q } from '@actual-app/core/shared/query'
import type { RuleEntity, ScheduleEntity, TransactionEntity, TransactionFilterEntity } from '@actual-app/core/types/models'
import { useEffect, useMemo, useState } from 'react'
import { useAccounts, useCategories, usePayees } from '../../data'
import { send } from '../../engine'
import type { Condition, Names } from './meta'

/** Every rule, in the order the engine runs them (stage, then most specific first). */
export const useRules = () => useQuery({ queryKey: ['rules'], queryFn: () => send('rules-get') as Promise<RuleEntity[]> })

const rows = async <T,>(table: string) => ((await send('query', q(table).select('*').serialize())) as { data: T[] }).data
export const useSchedules = () => useQuery({ queryKey: ['schedules', 'all'], queryFn: () => rows<ScheduleEntity>('schedules') })
export const useSavedFilters = () => useQuery({ queryKey: ['transaction-filters'], queryFn: () => rows<TransactionFilterEntity>('transaction_filters') })

/** Turns ids in rule values into names. Unknown ids read as "deleted" rather than a raw id. */
export function useNames(): Names {
  const { data: payees } = usePayees()
  const { data: accounts } = useAccounts()
  const { data: categories } = useCategories()
  const { data: schedules } = useSchedules()
  const { data: filters } = useSavedFilters()
  return useMemo(() => {
    const map = <T extends { id: string }>(list: T[] | undefined, name: (t: T) => string | undefined | null) => new Map(list?.map((t) => [t.id, name(t) ?? '']))
    const payee = map(payees, (p) => p.name)
    const maps = {
      payee,
      account: map(accounts, (a) => a.name),
      category: map(categories?.list, (c) => c.name),
      category_group: map(categories?.grouped, (g) => g.name),
      schedule: map(schedules, (s) => s.name || payee.get(s._payee) || 'Unnamed schedule'),
      saved: map(filters, (f) => f.name),
    }
    const loaded = !!(payees && accounts && categories)
    return (kind, id) => maps[kind].get(id as string) ?? (loaded ? `(deleted ${kind.replace('_', ' ')})` : '…')
  }, [payees, accounts, categories, schedules, filters])
}

async function fetchMatches(conditions: Condition[], conditionsOp: 'and' | 'or', parentsOnly: boolean) {
  const { filters } = await send('make-filters-from-conditions', { conditions })
  if (!filters.length) return null
  const query = q('transactions').filter({ [conditionsOp === 'or' ? '$or' : '$and']: filters, ...(parentsOnly ? { is_child: false } : null) })
  return ((await send('query', query.select('*').orderBy({ date: 'desc' }).serialize())) as { data: TransactionEntity[] }).data
}

/** Transactions that the conditions match right now. `null` when no condition is usable yet. */
export const useMatches = (conditions: Condition[], conditionsOp: 'and' | 'or', parentsOnly: boolean) =>
  useQuery({ queryKey: ['rule-matches', conditions, conditionsOp, parentsOnly], queryFn: () => fetchMatches(conditions, conditionsOp, parentsOnly), placeholderData: keepPreviousData })

/** `value`, but only after it has stopped changing for `ms`. Keeps typing from firing a query per keystroke. */
export function useDebounced<T>(value: T, ms = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return settled
}
