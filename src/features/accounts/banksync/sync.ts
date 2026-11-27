import { useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { AccountEntity, BankSyncStatus, SyncServerGoCardlessAccount, SyncServerPluggyAiAccount, SyncServerSimpleFinAccount } from '@actual-app/core/types/models'
import { invalidateAll, useServer } from '../../../data'
import type { Account } from '../../../data'
import { send } from '../../../engine'
import { dismissNotice, notify, toast } from '../../../ui'

// Bank sync, on the engine's own handlers. The engine talks to the sync server, and the sync server talks to the
// provider: this app never contacts a bank, and credentials only ever travel through `secret-set`.

export type ProviderId = 'goCardless' | 'simpleFin' | 'pluggyai'
export type Provider = {
  id: ProviderId
  name: string
  where: string
  about: string
  /** What `secret-set` stores for it on the sync server, in the order Actual asks. */
  secrets: { name: string; label: string; hint?: string }[]
  docs: string
}
export const providers: Provider[] = [
  {
    id: 'goCardless', name: 'GoCardless', where: 'Europe and the UK',
    about: 'Connects to most European banks. You approve access on your bank\'s own site, for 90 days at a time.',
    secrets: [{ name: 'gocardless_secretId', label: 'Secret ID' }, { name: 'gocardless_secretKey', label: 'Secret key' }],
    docs: 'https://actualbudget.org/docs/advanced/bank-sync/gocardless',
  },
  {
    id: 'simpleFin', name: 'SimpleFIN', where: 'United States and Canada',
    about: 'A paid bridge to North American banks. You link your banks at SimpleFIN and paste one setup token here.',
    secrets: [{ name: 'simplefin_token', label: 'Setup token', hint: 'Made in SimpleFIN Bridge under "Apps". It works once.' }],
    docs: 'https://actualbudget.org/docs/advanced/bank-sync/simplefin',
  },
  {
    id: 'pluggyai', name: 'Pluggy.ai', where: 'Brazil',
    about: 'Connects to Brazilian banks through your own Pluggy.ai application.',
    secrets: [{ name: 'pluggyai_clientId', label: 'Client ID' }, { name: 'pluggyai_clientSecret', label: 'Client secret' }, { name: 'pluggyai_itemIds', label: 'Item IDs', hint: 'Comma separated, from the Pluggy.ai dashboard.' }],
    docs: 'https://actualbudget.org/docs/advanced/bank-sync/pluggyai',
  },
]
export const providerName = (id: string | null | undefined) => providers.find((p) => p.id === id)?.name ?? (id || 'a bank')

/** Whether bank sync can work at all: it needs a sync server, and you signed in to it. */
export function useBankSyncReady() {
  const { data: server } = useServer()
  return server ? (server.status === 'signed-in' ? 'ready' : server.status === 'none' ? 'no-server' : 'signed-out') : 'loading'
}

type Status = { configured: boolean; error?: string }
const status = (name: 'gocardless-status' | 'simplefin-status' | 'pluggyai-status'): Promise<Status> =>
  send(name).then((r) => ({ configured: !!(r as { configured?: boolean } | null)?.configured, error: (r as { error?: string } | null)?.error }), () => ({ configured: false, error: 'unreachable' }))

/** Which providers the sync server has credentials for. */
export function useProviderStatus() {
  const ready = useBankSyncReady() === 'ready'
  return useQuery({
    queryKey: ['bank-sync-providers'],
    enabled: ready,
    queryFn: async (): Promise<Record<ProviderId, Status>> => {
      const [goCardless, simpleFin, pluggyai] = await Promise.all([status('gocardless-status'), status('simplefin-status'), status('pluggyai-status')])
      return { goCardless, simpleFin, pluggyai }
    },
  })
}

const secretProblem = (error: string, reason?: string) =>
  error === 'unauthorized' ? 'You are signed out of the sync server. Sign in again in Settings.'
  : reason === 'not-admin' ? 'Only a server administrator can set bank sync credentials.'
  : reason ? `The server refused these credentials (${reason}).`
  : 'The server did not accept these credentials. Check them and try again.'

/** Store a provider's credentials on the sync server. The values go to the engine's `secret-set` and nowhere else. */
export async function saveSecrets(provider: Provider, values: Record<string, string>) {
  for (const secret of provider.secrets) {
    const res = ((await send('secret-set', { name: secret.name, value: values[secret.name].trim() })) ?? {}) as { error?: string; reason?: string }
    if (res.error) throw new Error(secretProblem(res.error, res.reason))
  }
  // Actual clears the old access key so SimpleFIN trades the new setup token for a fresh one
  if (provider.id === 'simpleFin') await send('secret-set', { name: 'simplefin_accessKey', value: null })
  await invalidateAll()
}

/** An account at the bank, as a provider lists it, ready to be linked. */
export type External =
  | { provider: 'goCardless'; key: string; name: string; institution: string; balance: number | null; requisitionId: string; account: SyncServerGoCardlessAccount }
  | { provider: 'simpleFin'; key: string; name: string; institution: string; balance: number | null; account: SyncServerSimpleFinAccount }
  | { provider: 'pluggyai'; key: string; name: string; institution: string; balance: number | null; account: SyncServerPluggyAiAccount }

type Failure = { error?: string; error_code?: string; error_type?: string; reason?: string; message?: string }
const failure = (res: unknown, who: string) => {
  const f = (res ?? {}) as Failure
  if (!f.error && !f.error_code) return null
  if (f.error === 'unauthorized') return 'You are signed out of the sync server. Sign in again in Settings.'
  if (f.error_code === 'TIMED_OUT' || f.error === 'timeout') return `${who} took too long to answer. Try again in a moment.`
  if (f.error_code === 'INVALID_ACCESS_TOKEN') return `${who} no longer accepts the saved credentials. Set it up again.`
  return `${who} answered with an error: ${f.reason || f.message || f.error_type || f.error_code || f.error}.`
}

/** SimpleFIN and Pluggy.ai list every account the saved credentials can see. */
export async function listAccounts(provider: 'simpleFin' | 'pluggyai'): Promise<External[]> {
  if (provider === 'simpleFin') {
    const res = (await send('simplefin-accounts')) as { accounts?: { id: string; name: string; balance: number; org: { name: string; domain: string; id?: string } }[] }
    const problem = failure(res, 'SimpleFIN')
    if (problem) throw new Error(problem)
    return (res.accounts ?? []).map((a) => ({ provider, key: a.id, name: a.name, institution: a.org.name, balance: a.balance, account: { account_id: a.id, name: a.name, institution: a.org.name, orgDomain: a.org.domain, orgId: a.org.id, balance: a.balance } }))
  }
  type Pluggy = { id: string; name: string; type: string; taxNumber?: string; owner?: string; balance: number; bankData?: { automaticallyInvestedBalance: number; closingBalance: number } }
  const res = (await send('pluggyai-accounts')) as { accounts?: Pluggy[] }
  const problem = failure(res, 'Pluggy.ai')
  if (problem) throw new Error(problem)
  return (res.accounts ?? []).map((a) => {
    const balance = a.type === 'BANK' && a.bankData ? a.bankData.automaticallyInvestedBalance + a.bankData.closingBalance : a.balance
    const name = `${a.name.trim()} - ${a.type === 'BANK' ? a.taxNumber : a.owner}`
    return { provider, key: a.id, name, institution: a.name, balance, account: { account_id: a.id, name, institution: a.name, orgDomain: null, orgId: a.id, balance } }
  })
}

export type Bank = { id: string; name: string }
export async function listBanks(country: string): Promise<Bank[]> {
  const res = await send('gocardless-get-banks', country)
  const problem = failure(res, 'GoCardless')
  if (problem) throw new Error(problem)
  return (Array.isArray(res) ? (res as Bank[]) : ((res as { data?: Bank[] }).data ?? [])).map((b) => ({ id: b.id, name: b.name })).sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * GoCardless consent: ask the server for a one-off link, send the user to their bank in `tab` (opened by the caller
 * inside the click, or the browser would block it), then wait for the server to see the approval.
 */
export async function authorizeBank(institutionId: string, tab: Window | null): Promise<External[]> {
  const token = (await send('gocardless-create-web-token', { institutionId, accessValidForDays: 90 })) as { link?: string; requisitionId?: string }
  const problem = failure(token, 'GoCardless')
  if (problem || !token.link || !token.requisitionId) {
    tab?.close()
    throw new Error(problem ?? 'GoCardless did not return a link to your bank.')
  }
  if (tab) tab.location.href = token.link
  else window.open(token.link, '_blank', 'noopener')
  const res = (await send('gocardless-poll-web-token', { requisitionId: token.requisitionId })) as { data?: { id: string; accounts: SyncServerGoCardlessAccount[] }; error?: string; message?: string }
  if (res.error === 'timeout') throw new Error('The bank did not confirm within ten minutes. Start again when you are ready.')
  if (res.error || !res.data) throw new Error(`The bank link did not complete${res.message ? `: ${res.message}` : '.'}`)
  const { id, accounts } = res.data
  return accounts.map((a) => ({ provider: 'goCardless', key: a.account_id, name: a.name, institution: typeof a.institution === 'string' ? a.institution : a.institution.name, balance: a.balance ?? null, requisitionId: id, account: a }))
}
export const stopAuthorizing = () => void send('gocardless-poll-web-token-stop')

/** Link one bank account to a local account (`upgradingId`), or create a new local account for it. The engine downloads its transactions right away. */
export async function linkAccount(ext: External, target: { upgradingId: string } | { offBudget: boolean }) {
  const base = 'upgradingId' in target ? { upgradingId: target.upgradingId } : { offBudget: target.offBudget }
  try {
    if (ext.provider === 'goCardless') await send('gocardless-accounts-link', { ...base, requisitionId: ext.requisitionId, account: ext.account })
    else if (ext.provider === 'simpleFin') await send('simplefin-accounts-link', { ...base, externalAccount: ext.account })
    else await send('pluggyai-accounts-link', { ...base, externalAccount: ext.account })
  } finally {
    await invalidateAll()
  }
}

export async function unlinkAccount(id: AccountEntity['id']) {
  try {
    await send('account-unlink', { id })
  } finally {
    await invalidateAll()
  }
}

// ---- syncing ----

/** A linked account is one the engine has a bank and a remote account id for. */
export const isLinked = (a: AccountEntity) => !!a.account_sync_source && !!a.account_id

const statusWords: Partial<Record<BankSyncStatus, string>> = {
  failed: 'The last sync failed',
  'reauth-required': 'The bank wants you to approve access again. Link the account again',
  'attention-required': 'The bank says this account needs your attention there',
  'rate-limit-exceeded': 'The bank limits how often this can sync. Try again later',
  'timed-out': 'The bank took too long to answer last time',
  'account-missing': 'The bank no longer lists this account. Link it again',
  'not-configured': 'The sync server has no credentials for this provider any more',
}
/** A sentence for an account whose last sync went wrong, or null when it is fine. The engine keeps this status on the account. */
export const syncProblem = (a: AccountEntity) => (isLinked(a) && a.bank_sync_status ? (statusWords[a.bank_sync_status] ?? null) : null)

let syncing: readonly string[] = []
const watchers = new Set<() => void>()
const setSyncing = (ids: string[]) => {
  syncing = ids
  watchers.forEach((fn) => fn())
}
/** Ids of the accounts still waiting for, or in the middle of, a bank sync. */
export const useSyncing = () => useSyncExternalStore((fn) => (watchers.add(fn), () => void watchers.delete(fn)), () => syncing)

/** Actual syncs the budget before and after talking to the bank, so two devices cannot both add the same bank transaction. A budget that is not on a server passes straight through. */
async function syncBudget() {
  const res = (await send('sync')) as { error?: unknown } | null
  if (res?.error) throw new Error('The budget could not sync with the server, so nothing was downloaded from the bank. Fix sync first, then try again.')
}

type SyncResult = { errors: { accountId: string; message: string }[]; newTransactions: string[]; matchedTransactions: string[] }

/**
 * Download new transactions for these linked accounts (default: all of them), the way Actual orders it: sync the
 * budget first so other devices' transactions are here to match against, SimpleFIN in one batch, the rest one by
 * one, then sync the budget again. Problems are raised as notices and stay on the account as its status.
 */
export async function syncBank(accounts: Account[], ids?: string[]) {
  if (syncing.length) return
  const targets = accounts.filter((a) => isLinked(a) && !a.closed && (!ids || ids.includes(a.id)))
  if (!targets.length) return
  setSyncing(targets.map((a) => a.id))
  for (const a of targets) dismissNotice(`bank-sync-${a.id}`) // last time's complaint is about to be replaced or resolved
  let added = 0
  let matched = 0
  const failed: string[] = []
  const take = (accountId: string, res: SyncResult) => {
    added += res.newTransactions.length
    matched += res.matchedTransactions.length
    for (const e of res.errors) {
      failed.push(accountId)
      notify({ id: `bank-sync-${accountId}`, tone: 'error', title: `${targets.find((a) => a.id === accountId)?.name ?? 'An account'} did not sync`, message: e.message })
    }
  }
  try {
    await syncBudget()
    const batch = targets.filter((a) => a.account_sync_source === 'simpleFin')
    if (batch.length) {
      for (const r of await send('simplefin-batch-sync', { ids: batch.map((a) => a.id) })) take(r.accountId, r.res)
      setSyncing(syncing.filter((id) => !batch.some((a) => a.id === id)))
    }
    for (const a of targets.filter((t) => !batch.includes(t))) {
      take(a.id, await send('accounts-bank-sync', { ids: [a.id] }))
      setSyncing(syncing.filter((id) => id !== a.id))
      await invalidateAll()
    }
    if (added || matched) await syncBudget()
    const ok = targets.length - new Set(failed).size
    if (ok) toast(added || matched ? `Bank sync: ${added} new, ${matched} updated` : 'Bank sync: nothing new')
  } catch (e) {
    notify({ id: 'bank-sync', tone: 'error', title: 'Bank sync stopped', message: (e as { message?: string } | null)?.message || 'The sync server could not be reached.' })
  } finally {
    setSyncing([])
    await invalidateAll()
  }
}
