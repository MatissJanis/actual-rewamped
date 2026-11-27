import type { PayeeEntity } from '@actual-app/core/types/models'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { mutate, usePayees } from '../../data'
import { Button, Checkbox, ColumnHeader, EmptyState, Icon, Link, Menu, MenuGroup, MenuItem, MenuSeparator, MenuTrigger, PageHeader, Pane, Popover, PopoverTrigger, SearchField, Skeleton, Switch, Table, TableCell, TableHeader, TableRow, TextField, Tooltip, confirm, cx, toast } from '../../ui'
import { StatCard } from '../rules/StatCard'
import { refreshOrphans, useOrphanedPayees, usePayeeRuleCounts } from './data'
import sticky from '../rules/list.module.css'
import styles from './PayeesScreen.module.css'

const ROW = 50
const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
type Patch = Partial<PayeeEntity> & { id: string }
type Update = (...patches: Patch[]) => void
const transactionsOf = (id: string) => `/accounts?filters=${encodeURIComponent(JSON.stringify([{ field: 'payee', op: 'is', value: id }]))}`

function NewPayee() {
  const [name, setName] = useState('')
  return (
    <PopoverTrigger>
      <Button variant="onColor"><Icon name="plus" size={16} />New payee</Button>
      <Popover aria-label="New payee" placement="bottom end">
        {(close) => (
          <form
            className={styles.create}
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim()) return
              void mutate('payee-create', { name: name.trim() }).then(() => (void refreshOrphans(), toast(`Added ${name.trim()}`)), () => {})
              setName('')
              close()
            }}
          >
            <TextField autoFocus label="Name" value={name} onChange={setName} />
            <Button type="submit" variant="accent" isDisabled={!name.trim()}>Add payee</Button>
          </form>
        )}
      </Popover>
    </PopoverTrigger>
  )
}

/** The name, editable in place: Enter or leaving the box saves, Esc puts the old name back. */
function NameCell({ payee, onUpdate }: { payee: PayeeEntity; onUpdate: Update }) {
  return (
    <input
      key={payee.name}
      className={styles.name}
      aria-label={`Name of ${payee.name}`}
      defaultValue={payee.name}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.currentTarget.value = payee.name
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
      }}
      onBlur={(e) => {
        const name = e.currentTarget.value.trim()
        if (name && name !== payee.name) onUpdate({ id: payee.id, name })
        else e.currentTarget.value = payee.name
      }}
    />
  )
}

type RowProps = { payee: PayeeEntity; top: number; selected: boolean; orphaned: boolean; count: number; onToggle: (id: string) => void; onUpdate: Update; onRemove: (targets: PayeeEntity[]) => Promise<void> }

/** One payee. Memoised so scrolling and selecting only render the rows that changed. */
const PayeeRow = memo(function PayeeRow({ payee: p, top, selected, orphaned, count, onToggle, onUpdate, onRemove }: RowProps) {
  const isTransfer = !!p.transfer_acct
  return (
    <TableRow selected={selected} className={styles.row} style={{ transform: `translateY(${top}px)` }}>
      <TableCell className={styles.tight}>
        {isTransfer ? <Tooltip label="Transfer payees belong to an account"><span tabIndex={0} className={styles.lock} aria-label="Transfer payee, protected"><Icon name="lock" size={16} /></span></Tooltip>
          : <Checkbox aria-label={`Select ${p.name}`} isSelected={selected} onChange={() => onToggle(p.id)} />}
      </TableCell>
      <TableCell strong className={styles.nameCell}>
        {isTransfer ? <span className={styles.transfer}><span>{p.name}</span><i>Transfer</i></span> : <NameCell payee={p} onUpdate={onUpdate} />}
        {orphaned && !isTransfer && <i className={styles.badge}>Unused</i>}
      </TableCell>
      <TableCell className={styles.tight}>
        {!isTransfer && (
          <button type="button" aria-label={`Favourite ${p.name}`} aria-pressed={!!p.favorite} className={styles.star} onClick={() => onUpdate({ id: p.id, favorite: !p.favorite })}><Icon name="star" size={18} /></button>
        )}
      </TableCell>
      <TableCell className={styles.tight}>
        {!isTransfer && (
          <Tooltip label={p.learn_categories !== false ? 'Remembers the category you last used. Click to stop.' : 'Does not remember categories. Click to learn them.'}>
            <Button variant="quiet" size="sm" iconOnly aria-label={`Learn the category for ${p.name}`} aria-pressed={p.learn_categories !== false} className={styles.learn} onPress={() => onUpdate({ id: p.id, learn_categories: p.learn_categories === false })}><Icon name="sparkle" size={18} /></Button>
          </Tooltip>
        )}
      </TableCell>
      <TableCell className={styles.tight}>
        {count > 0 ? <Link to={`/rules?payee=${p.id}`} className={styles.rules}>{plural(count, 'rule')}</Link> : <Link to={`/rules?id=new&payee=${p.id}`} className={cx(styles.rules, styles.addRule)}><Icon name="plus" size={12} />Add rule</Link>}
      </TableCell>
      <TableCell className={styles.tight}>
        <MenuTrigger>
          <Button variant="quiet" size="sm" iconOnly aria-label={`More for ${p.name}`}><Icon name="more" size={16} /></Button>
          <Menu placement="bottom end">
            <MenuItem icon="accounts" href={transactionsOf(p.id)}>Show transactions</MenuItem>
            <MenuItem icon="rules" href={`/rules?payee=${p.id}`}>Rules for this payee</MenuItem>
            <MenuItem icon="plus" href={`/rules?id=new&payee=${p.id}`}>New rule</MenuItem>
            {!isTransfer && <MenuSeparator />}
            {!isTransfer && <MenuItem icon="trash" danger onAction={() => void onRemove([p]).catch(() => {})}>Delete</MenuItem>}
          </Menu>
        </MenuTrigger>
      </TableCell>
    </TableRow>
  )
})

export function PayeesScreen() {
  const { data: saved } = usePayees()
  // Edits show at once and are saved behind them: with thousands of payees the engine takes seconds to answer the refetch
  // (its unused-payees query is slow), and a star should not wait for that.
  // ponytail: one overlay entry per payee; two quick edits to the same payee can flicker. Queue per payee if it shows.
  const [pending, setPending] = useState<ReadonlyMap<string, Patch>>(new Map())
  const update = useCallback<Update>((...patches) => {
    setPending((m) => new Map([...m, ...patches.map((p) => [p.id, { ...m.get(p.id), ...p }] as const)]))
    const settle = () => setPending((m) => new Map([...m].filter(([id]) => !patches.some((p) => p.id === id))))
    void mutate('payees-batch-change', { updated: patches }).then(settle, settle)
  }, [])
  const payees = useMemo(() => (pending.size ? saved?.map((p) => (pending.has(p.id) ? { ...p, ...pending.get(p.id) } : p)) : saved), [saved, pending])
  const { data: orphans } = useOrphanedPayees()
  const { data: ruleCounts } = usePayeeRuleCounts()
  const [search, setSearch] = useState('')
  const [unusedOnly, setUnusedOnly] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())

  const needle = norm(search.trim())
  const shown = useMemo(() => (payees ?? []).filter((p) => (!needle || norm(p.name).includes(needle)) && (!unusedOnly || orphans?.has(p.id))), [payees, needle, unusedOnly, orphans])
  const editable = useMemo(() => shown.filter((p) => !p.transfer_acct), [shown])
  const picked = editable.filter((p) => selected.has(p.id))
  const own = useMemo(() => (payees ?? []).filter((p) => !p.transfer_acct), [payees])
  const unused = useMemo(() => own.filter((p) => orphans?.has(p.id)).length, [own, orphans])
  const toggle = useCallback((id: string) => setSelected((s) => new Set(s.has(id) ? [...s].filter((x) => x !== id) : [...s, id])), [])

  const list = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const hasRows = shown.length > 0
  useLayoutEffect(() => {
    if (list.current) setTop(list.current.getBoundingClientRect().top + window.scrollY)
  }, [hasRows])
  // oxlint-disable-next-line react/incompatible-library -- the virtualiser's functions are read during this render only
  const rows = useWindowVirtualizer({ count: shown.length, estimateSize: () => ROW, overscan: 12, scrollMargin: top })

  const remove = useCallback(async (targets: PayeeEntity[]) => {
    const ok = await confirm({
      title: targets.length === 1 ? `Delete ${targets[0].name}?` : `Delete ${targets.length} payees?`,
      body: 'Transactions that use them stay, but lose their payee.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    await mutate('payees-batch-change', { deleted: targets.map((p) => ({ id: p.id })) })
    setSelected(new Set())
    toast(targets.length === 1 ? `Deleted ${targets[0].name}` : `${targets.length} payees deleted`)
  }, [])

  async function merge(target: PayeeEntity) {
    const others = picked.filter((p) => p.id !== target.id)
    await mutate('payees-merge', { targetId: target.id, mergeIds: others.map((p) => p.id) })
    void refreshOrphans() // an unused payee that absorbs a used one is in use now
    setSelected(new Set())
    toast(`Merged ${plural(others.length, 'payee')} into ${target.name}`)
  }

  const allFavourite = picked.length > 0 && picked.every((p) => p.favorite)

  return (
    <>
      <PageHeader kicker="Who you pay" title="Payees" hero={<StatCard palette={6} label="Payees" value={own.length} foot={orphans ? `${unused} unused` : ''} action={<NewPayee />} />}>
        The people and places your money goes to. Rename them, merge duplicates, and star the ones you use most so they come first when you type.
      </PageHeader>
      <Pane main>
        <div className={styles.toolbar}>
          <SearchField aria-label="Search payees" placeholder="Search payees" value={search} onChange={setSearch} />
          {picked.length > 0 ? (
            <>
              <span className={styles.spacer} />
              <span className={styles.count}>{picked.length} selected</span>
              <Button onPress={() => update(...picked.map((p) => ({ id: p.id, favorite: !allFavourite })))}><Icon name="star" size={16} />{allFavourite ? 'Unstar' : 'Star'}</Button>
              {picked.length > 1 && (
                <MenuTrigger>
                  <Button><Icon name="merge" size={16} />Merge</Button>
                  <Menu placement="bottom end">
                    <MenuGroup title={`Merge ${picked.length} payees into`}>
                      {picked.slice(0, 12).map((p) => <MenuItem key={p.id} onAction={() => void merge(p).catch(() => {})}>{p.name}</MenuItem>)}
                    </MenuGroup>
                  </Menu>
                </MenuTrigger>
              )}
              <Button variant="danger" onPress={() => void remove(picked).catch(() => {})}><Icon name="trash" size={16} />Delete</Button>
            </>
          ) : (
            <>
              <span className={styles.spacer} />
              <Switch isSelected={unusedOnly} onChange={setUnusedOnly} className={styles.unused}>Unused only</Switch>
            </>
          )}
        </div>
        {!payees ? (
          <div className={styles.loading}>{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={34} />)}</div>
        ) : !shown.length ? (
          <EmptyState icon="payees" title={unusedOnly && !needle ? 'Every payee is in use' : payees.length ? 'No payees match' : 'No payees yet'}>
            {unusedOnly && !needle ? 'Nothing to tidy up. Payees appear here when no transaction uses them any more.' : payees.length ? 'Try a shorter search.' : 'Payees are added as you enter or import transactions.'}
          </EmptyState>
        ) : (
          <Table aria-label="Payees" columns="24px minmax(0, 1fr) 36px 52px 120px 36px" className={cx(styles.table, sticky.sticky)}>
            <TableHeader>
              <ColumnHeader>
                <Checkbox aria-label="Select all payees" isSelected={editable.length > 0 && picked.length === editable.length} isIndeterminate={picked.length > 0 && picked.length < editable.length} onChange={(on) => setSelected(new Set(on ? editable.map((p) => p.id) : []))} />
              </ColumnHeader>
              <ColumnHeader>Name</ColumnHeader>
              <ColumnHeader />
              <ColumnHeader>Learn</ColumnHeader>
              <ColumnHeader>Rules</ColumnHeader>
              <ColumnHeader />
            </TableHeader>
            <div ref={list} role="rowgroup" className={styles.rows} style={{ height: rows.getTotalSize() }}>
              {rows.getVirtualItems().map((v) => {
                const p = shown[v.index]
                return <PayeeRow key={p.id} payee={p} top={v.start - rows.options.scrollMargin} selected={selected.has(p.id)} orphaned={!!orphans?.has(p.id)} count={ruleCounts?.[p.id] ?? 0} onToggle={toggle} onUpdate={update} onRemove={remove} />
              })}
            </div>
          </Table>
        )}
      </Pane>
    </>
  )
}
