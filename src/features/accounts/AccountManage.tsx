import { useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { mutate, queryClient, useAccounts } from '../../data'
import type { Account } from '../../data'
import { send } from '../../engine'
import { money, parseMoney } from '../../format'
import { Button, CategoryPicker, Combobox, Dialog, DialogActions, Icon, Menu, MenuItem, MenuSeparator, MenuTrigger, Popover, PopoverTrigger, Switch, TextField, confirm, toast, useGo } from '../../ui'
import styles from './AccountManage.module.css'
import { BankSyncMenuItems } from './banksync/entry'
import { ImportMenuItem } from './import/entry'

// Which account's title is being renamed. The menu's "Rename" and the title live in different parts of the header.
let renaming: string | null = null
const watchers = new Set<() => void>()
function setRenaming(id: string | null) {
  renaming = id
  watchers.forEach((fn) => fn())
}
const watch = (fn: () => void) => {
  watchers.add(fn)
  return () => void watchers.delete(fn)
}

/** A closing menu hands focus back to its button; start the rename once that is over, or the input would lose focus at once. */
function renameAfterMenu(id: string) {
  const tick = () => (document.querySelector('[role="menu"]') ? requestAnimationFrame(tick) : setTimeout(() => setRenaming(id)))
  tick()
}

/** Accounts that share a sort order with `account`, in panel order: its on/off budget group, or the closed ones. */
const siblings = (accounts: Account[], account: Account) =>
  accounts.filter((a) => (account.closed ? !!a.closed : !a.closed && !!a.offbudget === !!account.offbudget))

/** Put `id` where the sibling at `index` is now (the engine inserts before `targetId`; null is the end). */
function moveAccount(list: Account[], id: string, index: number) {
  const rest = list.filter((a) => a.id !== id)
  return mutate('account-move', { id, targetId: rest[index]?.id ?? null })
}

/** The account name as the page title; click to rename in place. */
export function AccountTitle({ account }: { account: Account }) {
  const editing = useSyncExternalStore(watch, () => renaming) === account.id

  function finish(text: string | null) {
    setRenaming(null)
    const name = text?.trim()
    if (name && name !== account.name) void mutate('account-update', { id: account.id, name }).catch(() => {})
  }

  if (editing) {
    return (
      <input
        className={styles.titleInput}
        aria-label="Account name"
        defaultValue={account.name}
        autoFocus
        autoComplete="off"
        onFocus={(e) => e.currentTarget.select()}
        onBlur={(e) => finish(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') finish(e.currentTarget.value)
          else if (e.key === 'Escape') finish(null)
        }}
      />
    )
  }
  return (
    <button type="button" className={styles.titleButton} aria-label={`${account.name}. Rename`} onClick={() => setRenaming(account.id)}>
      {account.name}
    </button>
  )
}

function Notes({ account }: { account: Account }) {
  const id = `account-${account.id}`
  const { data } = useQuery({ queryKey: ['notes', id], queryFn: () => send('notes-get', { id }) })
  const note = data?.note ?? ''
  return (
    <PopoverTrigger>
      <Button variant="quiet" iconOnly aria-label={note ? 'Account notes (has a note)' : 'Account notes'} className={note ? styles.hasNote : undefined}><Icon name="note" /></Button>
      <Popover aria-label="Account notes" placement="bottom start">
        {(close) => (
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault()
              const next = new FormData(e.currentTarget).get('note') as string
              if (next !== note) void mutate('notes-save', { id, note: next }).catch(() => {})
              close()
            }}
          >
            <textarea
              name="note"
              className={styles.textarea}
              aria-label={`Notes for ${account.name}`}
              placeholder="Account number, contact, anything worth remembering"
              defaultValue={note}
              autoFocus
              onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && e.currentTarget.form?.requestSubmit()}
            />
            <div className={styles.actions}>
              <Button variant="quiet" onPress={close}>Cancel</Button>
              <Button variant="accent" size="sm" type="submit">Save note</Button>
            </div>
          </form>
        )}
      </Popover>
    </PopoverTrigger>
  )
}

/** Closing moves any balance elsewhere; leaving the budget (on budget to off budget) needs a category, as in Actual. */
function CloseDialog({ account, onDone }: { account: Account; onDone: () => void }) {
  const { data: accounts = [] } = useAccounts()
  const [to, setTo] = useState<string | null>(null)
  const [category, setCategory] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const hasBalance = account.balance !== 0
  const others = accounts.filter((a) => !a.closed && a.id !== account.id) // everywhere the balance could go: not the account being closed
  const needsCategory = !account.offbudget && !!accounts.find((a) => a.id === to)?.offbudget
  const error = !hasBalance ? null : !to ? 'Pick an account to move the balance to.' : to === account.id ? 'Pick a different account.' : needsCategory && !category ? 'Pick a category for money leaving the budget.' : null

  async function close() {
    setPending(true)
    try {
      await mutate('account-close', { id: account.id, transferAccountId: to ?? undefined, categoryId: (needsCategory && category) || undefined })
      onDone()
    } catch {
      setPending(false)
    }
  }

  return (
    <div className={styles.stack}>
      {hasBalance ? (
        <>
          <p className={styles.text}>{account.name} still holds <b className={styles.num} data-money="">{money(account.balance)}</b>. Closing it moves that balance with a transfer.</p>
          <Combobox
            label="Move the balance to"
            placeholder="Account"
            value={to}
            onChange={setTo}
            groups={[
              { title: 'On budget', items: others.filter((a) => !a.offbudget).map((a) => ({ id: a.id, label: a.name })) },
              { title: 'Off budget', items: others.filter((a) => a.offbudget).map((a) => ({ id: a.id, label: a.name })) },
            ]}
          />
          {needsCategory && <CategoryPicker label="Category for the transfer" value={category} onChange={setCategory} />}
        </>
      ) : (
        <p className={styles.text}>The balance is zero, so nothing needs to move. A closed account keeps its history and can be reopened; one with no transactions is removed.</p>
      )}
      <DialogActions>
        {error && <span className={styles.error}>{error}</span>}
        <Button variant="accent" isDisabled={!!error} isPending={pending} onPress={() => void close()}>Close account</Button>
      </DialogActions>
    </div>
  )
}

/** Header actions for one account: notes, rename, move, close / reopen, delete. */
export function AccountMenu({ account }: { account: Account }) {
  const { data: accounts = [] } = useAccounts()
  const go = useGo()
  const [closing, setClosing] = useState(false)
  const list = siblings(accounts, account)
  const index = list.findIndex((a) => a.id === account.id)

  // The engine deletes instead of closing when there are no transactions; do not strand the screen on a missing account.
  const leaveIfGone = () => !queryClient.getQueryData<Account[]>(['accounts'])?.some((a) => a.id === account.id) && go('/accounts')

  async function remove() {
    const ok = await confirm({ title: `Delete ${account.name}?`, body: 'The account and every transaction in it are removed for good. Transfers lose their other side. To keep the history, close the account instead.', confirmLabel: 'Delete account', danger: true })
    if (!ok) return
    await mutate('account-close', { id: account.id, forced: true })
    toast(`Deleted ${account.name}`)
    go('/accounts')
  }

  return (
    <>
      <Notes account={account} />
      <MenuTrigger>
        <Button variant="quiet" iconOnly aria-label="Account actions"><Icon name="more" /></Button>
        <Menu>
          <MenuItem icon="edit" onAction={() => renameAfterMenu(account.id)}>Rename</MenuItem>
          <MenuItem icon="up" isDisabled={index <= 0} onAction={() => void moveAccount(list, account.id, index - 1).catch(() => {})}>Move up</MenuItem>
          <MenuItem icon="down" isDisabled={index < 0 || index >= list.length - 1} onAction={() => void moveAccount(list, account.id, index + 1).catch(() => {})}>Move down</MenuItem>
          <MenuSeparator />
          <ImportMenuItem account={account} />
          <BankSyncMenuItems account={account} />
          {!account.closed && <MenuSeparator />}
          {account.closed ? (
            <MenuItem icon="undo" onAction={() => void mutate('account-reopen', { id: account.id }).catch(() => {})}>Reopen account</MenuItem>
          ) : (
            <MenuItem icon="lock" onAction={() => setClosing(true)}>Close account</MenuItem>
          )}
          <MenuItem icon="trash" danger onAction={() => void remove().catch(() => {})}>Delete permanently</MenuItem>
        </Menu>
      </MenuTrigger>
      <Dialog title={`Close ${account.name}`} isOpen={closing} onOpenChange={setClosing}>
        <CloseDialog
          account={account}
          onDone={() => {
            setClosing(false)
            toast(`Closed ${account.name}`)
            leaveIfGone()
          }}
        />
      </Dialog>
    </>
  )
}

/** "Add account" for the accounts side panel: name, on / off budget, starting balance. Pass children for a labelled button. */
export function NewAccountButton({ children }: { children?: ReactNode }) {
  const go = useGo()
  const [name, setName] = useState('')
  const [offBudget, setOffBudget] = useState(false)
  const [balance, setBalance] = useState('')
  const [pending, setPending] = useState(false)
  const cents = balance.trim() === '' ? 0 : parseMoney(balance)

  async function create(close: () => void) {
    if (!name.trim() || cents === null) return
    setPending(true)
    try {
      // the engine takes the starting balance in currency units, not cents
      const id = await mutate('account-create', { name: name.trim(), balance: cents / 100, offBudget })
      close()
      go(`/accounts/${id}`)
    } catch {
      /* mutate already showed the error */
    } finally {
      setPending(false)
    }
  }

  return (
    <PopoverTrigger
      onOpenChange={(open) => {
        if (!open) return
        setName('')
        setOffBudget(false)
        setBalance('')
      }}
    >
      {children ? <Button variant="accent" size="sm"><Icon name="plus" size={14} />{children}</Button> : <Button variant="quiet" size="sm" iconOnly aria-label="Add account"><Icon name="plus" size={16} /></Button>}
      <Popover aria-label="Add account" placement="bottom start">
        {(close) => (
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault()
              void create(close)
            }}
          >
            <TextField label="Account name" placeholder="Everyday checking" value={name} onChange={setName} autoFocus autoComplete="off" />
            <TextField label="Starting balance" placeholder={money(0)} value={balance} onChange={setBalance} isInvalid={cents === null} errorMessage="That is not an amount" description="What it holds today. Use a minus for debt." inputMode="decimal" autoComplete="off" />
            <Switch isSelected={offBudget} onChange={setOffBudget}>Off budget (tracked, not budgeted)</Switch>
            <div className={styles.actions}>
              <Button variant="quiet" size="sm" style={{ marginRight: 'auto' }} onPress={() => { close(); go('/accounts/bank-sync') }}><Icon name="cloud" size={14} />Link a bank</Button>
              <Button variant="quiet" onPress={close}>Cancel</Button>
              <Button variant="accent" size="sm" type="submit" isDisabled={!name.trim() || cents === null} isPending={pending}>Add account</Button>
            </div>
          </form>
        )}
      </Popover>
    </PopoverTrigger>
  )
}
