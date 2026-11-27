import { useDeferredValue, useEffect, useState } from 'react'
import { useIsFetching } from '@tanstack/react-query'
import { useParams, useSearchParams } from 'react-router'
import type { RuleConditionEntity } from '@actual-app/core/types/models'
import { useAccounts } from '../../data'
import type { Account } from '../../data'
import { money } from '../../format'
import { AnimatedNumber, Button, Card, CardRow, EmptyState, Icon, Kicker, Menu, MenuItem, MenuSeparator, MenuTrigger, PageHeader, Pane, SearchField, Stats, useGo, cardAccent, useAccent, usePhone } from '../../ui'
import { AccountMenu, AccountTitle } from './AccountManage'
import styles from './AccountScreen.module.css'
import { FilterButton, FilterChips } from './Filters'
import { MobileTransactions } from './MobileTransactions'
import { ReconcileBanner, ReconcileButton } from './Reconcile'
import { TransactionTable } from './TransactionTable'
import { BankSyncMark } from './banksync/entry'
import { ImportDropTarget } from './import/entry'
import { useCommands } from '../command'
import { exportView } from './import/export'
import { defaultSort, useTotals } from './queries'
import type { Sort, Spec, View } from './queries'

const views: Record<View, { title: string; kicker: string }> = {
  all: { title: 'All accounts', kicker: 'Everything' },
  'on-budget': { title: 'On budget', kicker: 'Accounts' },
  'off-budget': { title: 'Off budget', kicker: 'Accounts' },
  uncategorized: { title: 'Uncategorized', kicker: 'Needs a category' },
}

/** `?filters=<json>` is the cross-feature contract: Actual rule conditions. Anything unreadable is ignored. */
function readConditions(text: string | null): RuleConditionEntity[] {
  try {
    const parsed: unknown = text ? JSON.parse(text) : []
    return Array.isArray(parsed) ? (parsed.filter((c) => c && typeof c === 'object' && 'field' in c && 'op' in c) as RuleConditionEntity[]) : []
  } catch {
    return []
  }
}

// How the table is shown. Actual keeps no synced preference for these, so they live in this browser.
type ViewOptions = { balance: boolean; splitAmount: boolean; collapsed: boolean }
const VIEW_PREF = 'accounts.view'
function readView(): ViewOptions {
  try {
    return { balance: false, splitAmount: false, collapsed: false, ...(JSON.parse(localStorage.getItem(VIEW_PREF) ?? '{}') as Partial<ViewOptions>) }
  } catch {
    return { balance: false, splitAmount: false, collapsed: false }
  }
}

export function AccountScreen({ view }: { view?: View }) {
  const { id } = useParams()
  const { data: accounts } = useAccounts()
  const account = view ? undefined : accounts?.find((a) => a.id === id)
  useAccent(account && !account.closed ? cardAccent(account.color) : undefined)

  if (!view && accounts && !account) {
    return <Pane main><EmptyState icon="accounts" title="That account is gone">It may have been deleted on another device. Pick another from the panel on the left.</EmptyState></Pane>
  }
  if (!view && !account) return <Pane main>{null}</Pane>
  // Keyed, so search, selection and the open new-transaction row start fresh for each account or view.
  return <Screen key={view ?? id} view={view} account={account} />
}

function Screen({ view, account }: { view?: View; account?: Account }) {
  const scope = view ?? account!.id
  const [params, setParams] = useSearchParams()
  // The URL is where filters come from and go to (other features link here with them), but while this screen is up its own
  // state leads: the address bar updates a beat after each edit, too late to drive a field someone is typing in.
  const urlKey = `${params.get('op') === 'or' ? 'or' : 'and'}|${params.get('filters') ?? ''}`
  const fromUrl = () => ({ key: urlKey, awaiting: null as string | null, conditions: readConditions(params.get('filters')), conditionsOp: params.get('op') === 'or' ? ('or' as const) : ('and' as const) })
  const [filters, setFiltersState] = useState(fromUrl)
  if (filters.awaiting === urlKey) setFiltersState({ ...filters, key: urlKey, awaiting: null }) // the address caught up with our own edit
  else if (filters.awaiting === null && filters.key !== urlKey) setFiltersState(fromUrl()) // someone navigated here with other filters
  const { conditions, conditionsOp } = filters
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>(defaultSort)
  const [adding, setAdding] = useState(false)
  // `?add=1` (the command bar and the T shortcut link here) opens the new-transaction row with its first cell focused,
  // then drops out of the address so Back does not open it again.
  const [addSignal, setAddSignal] = useState(0)
  const wantsAdd = params.get('add') === '1'
  const [handledAdd, setHandledAdd] = useState(false)
  if (wantsAdd !== handledAdd) {
    setHandledAdd(wantsAdd)
    if (wantsAdd) {
      setAdding(true)
      setAddSignal(addSignal + 1)
    }
  }
  useEffect(() => {
    if (!wantsAdd) return
    const p = new URLSearchParams(params)
    p.delete('add')
    setParams(p, { replace: true })
  }, [wantsAdd, params, setParams])
  const phone = usePhone() // phones get a list and an editor sheet in place of the table
  const [statement, setStatement] = useState<number | null>(null)
  const [reconcileOpen, setReconcileOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [options, setOptions] = useState(readView)
  function toggleOption(key: keyof ViewOptions) {
    const next = { ...options, [key]: !options[key] }
    setOptions(next)
    try {
      localStorage.setItem(VIEW_PREF, JSON.stringify(next))
    } catch {
      /* a private window may refuse storage; the choice still holds for this visit */
    }
  }

  // The table follows the typed text a beat behind, so typing never waits on a query. And it never asks for a search while
  // the last one is still running: a search reads every transaction and the engine answers one call at a time, so asking on
  // each keystroke made the answer for the finished word wait behind one for every letter on the way to it.
  const typed = useDeferredValue(search)
  const searching = useIsFetching({ queryKey: ['transactions'] }) > 0
  const [searchFor, setSearchFor] = useState('')
  if (!searching && searchFor !== typed) setSearchFor(typed)
  const spec: Spec = { scope, conditions, conditionsOp, search: searchFor, sort }
  const go = useGo()
  useCommands([
    ...(account && !account.closed && statement === null ? [{ id: 'accounts.reconcile', title: `Reconcile ${account.name}`, icon: 'lock' as const, keywords: 'statement balance', run: () => setReconcileOpen(true) }] : []),
    ...(account && !account.closed ? [{ id: 'accounts.import', title: `Import transactions into ${account.name}`, icon: 'upload' as const, keywords: 'ofx qfx qif csv camt file bank', run: () => go(`/accounts/${account.id}/import`) }] : []),
    { id: 'accounts.export', title: 'Export these transactions to CSV', icon: 'download', keywords: 'download', run: () => exportView(spec, account?.name) },
  ])
  const { data: totals } = useTotals(spec)

  function setFilters(next: RuleConditionEntity[], op: 'and' | 'or') {
    const p = new URLSearchParams(params)
    if (next.length) p.set('filters', JSON.stringify(next))
    else p.delete('filters')
    if (op === 'or') p.set('op', 'or')
    else p.delete('op')
    setFiltersState({ key: filters.key, awaiting: `${op}|${p.get('filters') ?? ''}`, conditions: next, conditionsOp: op })
    setParams(p, { replace: true })
  }
  const filterProps = { conditions, conditionsOp, onChange: setFilters, isOpen: filtersOpen, onOpenChange: setFiltersOpen } as const
  const addTag = (tag: string) => {
    const has = conditions.some((c) => c.field === 'notes' && c.op === 'hasTags' && c.value === tag)
    if (!has) setFilters([...conditions, { field: 'notes', op: 'hasTags', value: tag }], conditionsOp)
  }
  const group = view ? views[view] : undefined
  const kicker = group?.kicker ?? (account?.closed ? 'Closed account' : account?.offbudget ? 'Off budget account' : 'On budget account')
  const balance = totals?.balance ?? account?.balance ?? 0
  const stats = [
    { label: view === 'uncategorized' ? 'To categorise' : 'Balance', main: true, negative: balance < 0, value: <span data-money><AnimatedNumber value={balance} format={money} /></span> },
    ...(totals && view !== 'uncategorized' ? [
      { label: 'Cleared', value: <span data-money>{money(totals.cleared)}</span> },
      { label: 'Uncleared', value: <span data-money>{money(totals.uncleared)}</span> },
    ] : []),
    ...(totals?.filtered != null ? [{ label: 'Showing', value: <span data-money>{money(totals.filtered)}</span> }] : []),
  ]

  return (
    <>
      <PageHeader
        toolbar={<><Kicker>{kicker}</Kicker>{account && <BankSyncMark account={account} />}{account && <AccountMenu account={account} />}</>}
        title={account ? <AccountTitle account={account} /> : group!.title}
        hero={
          account && (
            <Card hero palette={account.closed ? undefined : account.color} className={account.closed ? styles.closed : undefined} aria-hidden>
              <CardRow><span className={styles.cardName}>{account.name}</span></CardRow>
              <CardRow className={styles.cardFoot}>
                <span>{account.offbudget ? 'Off budget' : 'On budget'}{account.mask ? ` · •••• ${account.mask}` : ''}</span>
                <Icon name="contactless" size={26} />
              </CardRow>
            </Card>
          )
        }
      >
        <Stats items={stats} />
      </PageHeader>
      {account && <ImportDropTarget account={account} />}
      <Pane main>
        <div className={styles.top}>
          <div className={styles.toolbar}>
            <SearchField aria-label="Search transactions" placeholder="Search payee, category, notes, amount" value={search} onChange={setSearch} />
            <FilterButton {...filterProps} />
            <span className={styles.spacer} />
            <MenuTrigger>
              <Button iconOnly variant="quiet" aria-label="View options"><Icon name="settings" /></Button>
              <Menu placement="bottom end">
                {!phone && (
                  <>
                    <MenuItem hint={options.balance ? 'On' : 'Off'} onAction={() => toggleOption('balance')}>Running balance</MenuItem>
                    <MenuItem hint={options.splitAmount ? 'On' : 'Off'} onAction={() => toggleOption('splitAmount')}>Payment and deposit columns</MenuItem>
                    <MenuItem hint={options.collapsed ? 'On' : 'Off'} onAction={() => toggleOption('collapsed')}>Fold all splits</MenuItem>
                    <MenuSeparator />
                  </>
                )}
                <MenuItem icon="download" onAction={() => void exportView(spec, account?.name)}>Export to CSV</MenuItem>
              </Menu>
            </MenuTrigger>
            {account && !account.closed && statement === null && <ReconcileButton account={account} onStart={setStatement} open={reconcileOpen} onOpenChange={setReconcileOpen} />}
            <Button variant="accent" className={styles.add} aria-expanded={adding} onPress={() => setAdding(true)}><Icon name="plus" />Add transaction</Button>
          </div>
          <FilterChips {...filterProps} />
          {account && statement !== null && <ReconcileBanner account={account} statement={statement} onExit={() => setStatement(null)} />}
        </div>
        {phone ? (
          <MobileTransactions spec={spec} account={account} adding={adding} onAddingChange={setAdding} />
        ) : (
        <TransactionTable
          spec={spec}
          onSort={setSort}
          account={account}
          showBalance={options.balance}
          splitAmount={options.splitAmount}
          collapsed={options.collapsed}
          adding={adding}
          addSignal={addSignal}
          onAddingChange={setAdding}
          onTag={addTag}
        />
        )}
      </Pane>
    </>
  )
}
