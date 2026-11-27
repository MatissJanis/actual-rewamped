import { useMemo } from 'react'
import { useAccounts, useCategories, usePayees } from '../../data'
import { groupColor } from '../../ui'
import { useTags } from './queries'

/** Id lookups every row needs, built once per data change. */
export function useLookups() {
  const { data: accounts = [] } = useAccounts()
  const { data: payees = [] } = usePayees()
  const { data: categories } = useCategories()
  const { data: tags = [] } = useTags()
  return useMemo(() => {
    const account = new Map(accounts.map((a) => [a.id, a]))
    const payee = new Map(payees.map((p) => [p.id, p]))
    const category = new Map<string, { name: string; color?: string }>()
    let i = 0
    for (const g of categories?.grouped ?? []) {
      const color = g.hidden ? undefined : g.is_income ? 'var(--group-income)' : groupColor(i++)
      for (const c of g.categories ?? []) category.set(c.id, { name: c.name, color: c.hidden ? undefined : color })
    }
    const transferAccount = (id: string | null | undefined) => account.get(payee.get(id ?? '')?.transfer_acct ?? '')
    return { accounts, payees, account, payee, category, transferAccount, tagColors: new Map(tags.map((t) => [t.tag, t.color])) }
  }, [accounts, payees, categories, tags])
}
export type Lookups = ReturnType<typeof useLookups>
