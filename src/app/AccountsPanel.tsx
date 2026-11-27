import { useState } from 'react'
import type { DragEvent } from 'react'
import { mutate, useAccounts } from '../data'
import type { Account } from '../data'
import { money } from '../format'
import { Icon, Link, PageHeader, Pane, Skeleton, Stats, cardVars, cx } from '../ui'
import { NewAccountButton } from '../features/accounts/AccountManage'
import { BankSyncMark } from '../features/accounts/banksync/entry'
import styles from './AccountsPanel.module.css'

const total = (list: Account[]) => list.reduce((sum, a) => sum + a.balance, 0)

// Drag an account onto a sibling to reorder it. Module state: only one drag happens at a time.
let dragged: { id: string; list: Account[] } | null = null

/** One account card. `list` is the group it can be reordered within. */
function AccountLink({ account: a, list }: { account: Account; list: Account[] }) {
  const [drop, setDrop] = useState<'before' | 'after' | null>(null)
  const side = (e: DragEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientY < r.top + r.height / 2 ? 'before' : 'after'
  }
  const accepts = () => dragged !== null && dragged.id !== a.id && dragged.list === list
  return (
    <Link
      to={`/accounts/${a.id}`}
      className={cx(styles.account, a.closed ? styles.closed : null)}
      style={a.closed ? undefined : cardVars(a.color)}
      data-drop={drop ?? undefined}
      draggable
      onDragStart={(e) => {
        dragged = { id: a.id, list }
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragEnd={() => (dragged = null)}
      onDragOver={(e) => {
        if (!accepts()) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setDrop(side(e))
      }}
      onDragLeave={() => setDrop(null)}
      onDrop={(e) => {
        setDrop(null)
        if (!accepts()) return
        e.preventDefault()
        const rest = list.filter((x) => x.id !== dragged!.id)
        // the engine inserts before `targetId`; null is the end
        void mutate('account-move', { id: dragged!.id, targetId: rest[rest.indexOf(a) + (side(e) === 'after' ? 1 : 0)]?.id ?? null }).catch(() => {})
      }}
    >
      <span className={styles.name}>{a.name}<BankSyncMark account={a} quiet /></span>
      <span className={styles.num} data-money="">{money(a.balance)}</span>
    </Link>
  )
}

function Group({ title, to, accounts }: { title: string; to: string; accounts: Account[] }) {
  if (!accounts.length) return null
  return (
    <>
      <Link to={to} className={styles.groupHead}>
        <span>{title}</span>
        <span className={styles.num} data-money="">{money(total(accounts))}</span>
      </Link>
      {accounts.map((a) => <AccountLink key={a.id} account={a} list={accounts} />)}
    </>
  )
}

/** The floating side panel: every account as a mini gradient card. On a phone it is a screen of its own (`home`), the Accounts tab's first. */
export function AccountsPanel({ home }: { home?: boolean }) {
  const { data: accounts } = useAccounts()
  const [showClosed, setShowClosed] = useState(false)
  const open = accounts?.filter((a) => !a.closed) ?? []
  const closed = accounts?.filter((a) => a.closed) ?? []

  return (
    <>
    {home && (
      <PageHeader kicker="Everything you have" title="Accounts">
        <Stats items={[{ label: 'Net worth', main: true, negative: total(accounts ?? []) < 0, value: <span data-money="">{money(total(accounts ?? []))}</span> }]} />
      </PageHeader>
    )}
    <Pane main={home} className={cx(styles.side, home && styles.home)} aria-label="Accounts">
      <div className={styles.head}>
        {home ? (
          <Link to="/accounts?all=1" className={styles.all}>All transactions<Icon name="right" size={16} /></Link>
        ) : (
          <h2 className={styles.title}>
            <Link to="/accounts" end>Accounts</Link>
          </h2>
        )}
        <NewAccountButton />
      </div>
      {!accounts ? (
        <div className={styles.loading}><Skeleton height={50} /><Skeleton height={50} /><Skeleton height={50} /></div>
      ) : !accounts.length ? (
        <div className={styles.empty}>
          <p>No accounts yet. Add one to start tracking where your money lives.</p>
          <NewAccountButton>Add account</NewAccountButton>
        </div>
      ) : (
        <>
          <Group title="On budget" to="/accounts/on-budget" accounts={open.filter((a) => !a.offbudget)} />
          <Group title="Off budget" to="/accounts/off-budget" accounts={open.filter((a) => a.offbudget)} />
          {closed.length > 0 && (
            <>
              <button type="button" className={styles.groupHead} aria-expanded={showClosed} onClick={() => setShowClosed(!showClosed)}>
                <span>Closed</span>
                <span className={styles.toggle}>{closed.length}<Icon name={showClosed ? 'up' : 'down'} size={14} /></span>
              </button>
              {showClosed && closed.map((a) => (
                <Link key={a.id} to={`/accounts/${a.id}`} className={cx(styles.account, styles.closed)}>
                  <span className={styles.name}>{a.name}</span>
                  <span className={styles.num} data-money="">{money(a.balance)}</span>
                </Link>
              ))}
            </>
          )}
        </>
      )}
      {!home && (
        <div className={styles.foot}>
          <span>Net worth</span>
          <span className={styles.num} data-money="">{money(total(accounts ?? []))}</span>
        </div>
      )}
    </Pane>
    </>
  )
}
