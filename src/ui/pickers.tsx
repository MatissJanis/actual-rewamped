import { mutate, useAccounts, useBudgetMonth, useCategories, usePayees } from '../data'
import { money } from '../format'
import { Combobox } from './Combobox'
import type { ComboGroup } from './Combobox'

/** What every picker takes: an id in, an id out, plus how it should sit on the page. */
type PickerProps = {
  value: string | null
  onChange: (id: string | null) => void
  label?: string
  'aria-label'?: string
  placeholder?: string
  variant?: 'field' | 'cell'
  clearable?: boolean
  isDisabled?: boolean
  autoFocus?: boolean
  className?: string
}

type CategoryProps = PickerProps & {
  /** Show each category's balance for this month (`'2026-11'`). */
  month?: string
  /** Include hidden categories, dimmed. Off by default. */
  showHidden?: boolean
  /** Adds a "Split" entry at the top; choosing it gives the value `'split'`. */
  allowSplit?: boolean
  /** Leave out income categories. */
  expenseOnly?: boolean
}

/** Pick a category, grouped by category group. */
export function CategoryPicker({ month, showHidden, allowSplit, expenseOnly, ...rest }: CategoryProps) {
  const { data } = useCategories()
  const { data: budget } = useBudgetMonth(month ?? '', { enabled: !!month })
  const balances = new Map(budget?.categoryGroups.flatMap((g) => g.categories.map((c) => [c.id, c.balance] as const)))
  const groups: ComboGroup[] = (data?.grouped ?? [])
    .filter((g) => (showHidden || !g.hidden) && !(expenseOnly && g.is_income))
    .map((g) => ({
      title: g.name,
      items: (g.categories ?? [])
        .filter((c) => showHidden || !c.hidden)
        .map((c) => ({ id: c.id, label: c.name, dim: !!(c.hidden || g.hidden), hint: month && !g.is_income && balances.has(c.id) ? <span data-money="">{money(balances.get(c.id))}</span> : undefined })),
    }))
  if (allowSplit) groups.unshift({ title: 'More than one', items: [{ id: 'split', label: 'Split' }] })
  return <Combobox placeholder="Category" {...rest} groups={groups} />
}

type PayeeProps = PickerProps & { /** Leave out the "Transfer" section. */ noTransfers?: boolean; /** Offer `Create "..."` for unknown names. On by default. */ allowCreate?: boolean; /** Create the payee yourself (return its id) when you need to know a creation is under way. */ onCreate?: (name: string) => Promise<string> }

/** Pick a payee: favourites first, then the rest, then transfers to other accounts. Typing a new name can create it. */
export function PayeePicker({ noTransfers, allowCreate = true, onCreate, ...rest }: PayeeProps) {
  const { data: payees = [] } = usePayees()
  const { data: accounts = [] } = useAccounts()
  const closed = new Set(accounts.filter((a) => a.closed).map((a) => a.id))
  const item = (p: (typeof payees)[number]) => ({ id: p.id, label: p.name })
  const regular = payees.filter((p) => !p.transfer_acct)
  const groups: ComboGroup[] = [
    { title: 'Favourites', items: regular.filter((p) => p.favorite).map(item) },
    { title: 'Payees', items: regular.filter((p) => !p.favorite).map(item) },
    { title: 'Transfer to or from', items: noTransfers ? [] : payees.filter((p) => p.transfer_acct && !closed.has(p.transfer_acct)).map(item) },
  ]
  return <Combobox placeholder="Payee" {...rest} groups={groups} onCreate={allowCreate ? (onCreate ?? ((name) => mutate('payee-create', { name }))) : undefined} />
}

type AccountProps = PickerProps & { /** Include closed accounts, dimmed. */ showClosed?: boolean; /** Only on budget or only off budget accounts. */ only?: 'on-budget' | 'off-budget' }

/** Pick an account, grouped on budget / off budget. */
export function AccountPicker({ showClosed, only, ...rest }: AccountProps) {
  const { data: accounts = [] } = useAccounts()
  const item = (a: (typeof accounts)[number]) => ({ id: a.id, label: a.name, dim: !!a.closed })
  const open = accounts.filter((a) => !a.closed)
  const groups: ComboGroup[] = [
    { title: 'On budget', items: only === 'off-budget' ? [] : open.filter((a) => !a.offbudget).map(item) },
    { title: 'Off budget', items: only === 'on-budget' ? [] : open.filter((a) => a.offbudget).map(item) },
    { title: 'Closed', items: showClosed ? accounts.filter((a) => a.closed).map(item) : [] },
  ]
  return <Combobox placeholder="Account" {...rest} groups={groups} />
}
