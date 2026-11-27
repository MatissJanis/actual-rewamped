import { useAccounts } from '../../../data'
import type { Account } from '../../../data'
import { MenuItem, Tooltip, cx } from '../../../ui'
import styles from './BankSync.module.css'
import { isLinked, providerName, syncBank, syncProblem, useSyncing } from './sync'

/** Account menu rows for bank sync: sync now when linked, and the way to the bank sync screen. */
export function BankSyncMenuItems({ account }: { account: Account }) {
  const { data: accounts = [] } = useAccounts()
  const busy = useSyncing().length > 0
  if (account.closed) return null
  return isLinked(account) ? (
    <>
      <MenuItem icon="sync" isDisabled={busy} hint={providerName(account.account_sync_source)} onAction={() => void syncBank(accounts, [account.id])}>Sync with bank</MenuItem>
      <MenuItem icon="cloud" href="/accounts/bank-sync">Bank sync settings</MenuItem>
    </>
  ) : (
    <MenuItem icon="cloud" href={`/accounts/bank-sync?link=${account.id}`}>Link to a bank</MenuItem>
  )
}

/**
 * A small dot for a linked account: green when fine, red with the reason when its last sync failed, pulsing while it downloads.
 * Nothing for unlinked accounts. `quiet` is for the accounts panel: no tooltip (it sits inside a link) and nothing at all when all is well.
 */
export function BankSyncMark({ account, quiet }: { account: Account; quiet?: boolean }) {
  const busy = useSyncing().includes(account.id)
  if (!isLinked(account)) return null
  const problem = syncProblem(account)
  const label = busy ? 'Downloading from the bank' : (problem ?? `Linked to ${providerName(account.account_sync_source)}`)
  const dot = <span className={cx(styles.dot, quiet && styles.quiet, busy ? styles.busy : problem ? styles.err : null)} />
  if (quiet) return busy || problem ? <span className={styles.mark} role="img" aria-label={label} title={label}>{dot}</span> : null
  return (
    <Tooltip label={label}>
      <span className={styles.mark} role="img" aria-label={label} tabIndex={0}>{dot}</span>
    </Tooltip>
  )
}
