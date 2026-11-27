import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { defaultMappings, mappingsFromString, mappingsToString } from '@actual-app/core/server/util/custom-sync-mapping'
import type { Mappings } from '@actual-app/core/server/util/custom-sync-mapping'
import { q } from '@actual-app/core/shared/query'
import type { SyncedPrefs } from '@actual-app/core/types/prefs'
import { mutate, useAccounts, usePrefs } from '../../../data'
import type { Account } from '../../../data'
import { send } from '../../../engine'
import { money } from '../../../format'
import { Button, Combobox, EmptyState, FormSection, Icon, Link, PageHeader, Pane, Select, Skeleton, Stats, Switch, TextField, confirm, cx, toast, useGo } from '../../../ui'
import styles from './BankSync.module.css'
import { authorizeBank, isLinked, linkAccount, listAccounts, listBanks, providerName, providers, saveSecrets, stopAuthorizing, syncBank, syncProblem, unlinkAccount, useBankSyncReady, useProviderStatus, useSyncing } from './sync'
import type { External, Provider, ProviderId } from './sync'

const when = (stamp: string | null | undefined) => (stamp && Number(stamp) ? new Date(Number(stamp)).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : null)
const message = (e: unknown) => (e as { message?: string } | null)?.message || 'Something went wrong. Try again.'

function Problem({ children }: { children: ReactNode }) {
  return <p className={styles.problem} role="alert"><Icon name="warn" size={16} /><span>{children}</span></p>
}

/** `/accounts/bank-sync`: providers, every account's link, and the way to link more. `?link=<accountId>` opens linking for that account. */
export function BankSyncScreen() {
  const ready = useBankSyncReady()
  const { data: accounts } = useAccounts()
  const status = useProviderStatus()
  const syncing = useSyncing()
  const [params, setParams] = useSearchParams()
  const linkFor = params.get('link')
  const [linking, setLinking] = useState<{ provider?: ProviderId; account?: string } | null>(linkFor ? { account: linkFor } : null)
  useEffect(() => {
    if (linkFor) setParams({}, { replace: true })
  }, [linkFor, setParams])

  const open = (accounts?.filter((a) => !a.closed) ?? []).sort((a, b) => Number(!!a.offbudget) - Number(!!b.offbudget))
  const linked = open.filter(isLinked)
  const lastSync = linked.map((a) => Number(a.last_sync) || 0).reduce((a, b) => Math.max(a, b), 0)
  const anyConfigured = !!status.data && Object.values(status.data).some((s) => s.configured)

  return (
    <>
      <PageHeader kicker="Accounts" title="Bank sync">
        {linked.length ? (
          <Stats items={[{ label: 'Linked accounts', main: true, value: String(linked.length) }, { label: 'Last download', value: when(String(lastSync)) ?? 'Never' }, { label: 'Need attention', negative: linked.some(syncProblem), value: String(linked.filter(syncProblem).length) }]} />
        ) : (
          'Let your bank send transactions straight into your accounts. Actual matches them against what you already entered.'
        )}
      </PageHeader>
      <Pane main padded>
        {ready === 'loading' || !accounts ? (
          <><Skeleton height={56} /><Skeleton height={56} /></>
        ) : ready !== 'ready' ? (
          <>
            <EmptyState
              icon="cloud"
              title={ready === 'no-server' ? 'Bank sync needs a sync server' : 'Sign in to your sync server'}
              action={<Link to="/settings" className={styles.cta}>{ready === 'no-server' ? 'Set up a sync server' : 'Sign in'}<Icon name="right" size={16} /></Link>}
            >
              {ready === 'no-server'
                ? 'Banks only talk to a server, never to a web page. Your own Actual sync server keeps the bank credentials and fetches transactions for you. Connect one under Settings, then come back here.'
                : 'A sync server is set, but you are not signed in to it, so it will not fetch from your banks. Sign in under Settings.'}
            </EmptyState>
            <p className={styles.aside}>Until then, <b>Import</b> in any account's menu reads the files your bank lets you download.</p>
            {linked.length > 0 && <Accounts accounts={linked} ready={false} syncing={syncing} all={accounts} onLink={() => {}} />}
          </>
        ) : linking ? (
          <LinkFlow accounts={accounts} status={status.data} start={linking} onClose={() => setLinking(null)} />
        ) : (
          <>
            <FormSection title="Providers">
              {status.isPending ? <Skeleton height={56} /> : providers.map((p) => <ProviderRow key={p.id} provider={p} configured={!!status.data?.[p.id].configured} unreachable={status.data?.[p.id].error === 'unreachable'} />)}
            </FormSection>
            <FormSection title="Accounts">
              <div className={styles.bar}>
                <p className={styles.lede}>{linked.length ? 'Linked accounts download when you ask. Everything else stays as you typed it.' : anyConfigured ? 'No account is linked yet. Link one to a bank account, or let Actual make new accounts for what the bank has.' : 'Set up a provider above first. Then link accounts here.'}</p>
                {linked.length > 0 && <Button isPending={syncing.length > 0} onPress={() => void syncBank(accounts)}><Icon name="sync" size={16} />Sync all</Button>}
                <Button variant="accent" isDisabled={!anyConfigured} onPress={() => setLinking({})}><Icon name="plus" size={16} />Link a bank account</Button>
              </div>
              <Accounts accounts={open} all={accounts} ready syncing={syncing} onLink={(account) => setLinking({ account })} />
            </FormSection>
          </>
        )}
      </Pane>
    </>
  )
}

/** One provider: whether the server holds credentials for it, and the form that stores them. */
function ProviderRow({ provider, configured, unreachable }: { provider: Provider; configured: boolean; unreachable: boolean }) {
  const [editing, setEditing] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const filled = provider.secrets.every((s) => values[s.name]?.trim())
  const close = () => {
    setValues({}) // do not keep secrets in memory longer than the form is open
    setError(null)
    setEditing(false)
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!filled) return
    setBusy(true)
    setError(null)
    try {
      await saveSecrets(provider, values)
      toast(`${provider.name} is set up`)
      close()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={styles.item}>
      <div className={styles.line}>
        <span className={styles.text}>
          <b>{provider.name}<span className={styles.where}>{provider.where}</span></b>
          <span>{provider.about}</span>
        </span>
        <span className={cx(styles.chip, configured ? styles.ok : unreachable ? styles.bad : null)}>{configured ? <><Icon name="check" size={13} />Ready</> : unreachable ? 'Server did not answer' : 'Not set up'}</span>
        {!editing && <Button onPress={() => setEditing(true)}>{configured ? 'Replace credentials' : 'Set up'}</Button>}
      </div>
      {editing && (
        <form className={styles.panel} onSubmit={(e) => void save(e)}>
          <p className={styles.lede}>These are saved on your sync server, which uses them to reach {provider.name}. They are never stored in this browser. <a href={provider.docs} target="_blank" rel="noreferrer">How to get them</a></p>
          <div className={styles.fields}>
            {provider.secrets.map((s, i) => (
              <TextField key={s.name} label={s.label} description={s.hint} type="password" autoComplete="off" autoFocus={i === 0} value={values[s.name] ?? ''} onChange={(v) => setValues({ ...values, [s.name]: v })} />
            ))}
          </div>
          {error && <Problem>{error}</Problem>}
          <div className={styles.actions}>
            <Button variant="quiet" onPress={close}>Cancel</Button>
            <Button variant="accent" type="submit" isDisabled={!filled} isPending={busy}>Save on the server</Button>
          </div>
        </form>
      )}
    </div>
  )
}

function Accounts({ accounts, all, ready, syncing, onLink }: { accounts: Account[]; all: Account[]; ready: boolean; syncing: readonly string[]; onLink: (id: string) => void }) {
  const [settings, setSettings] = useState<string | null>(null)
  if (!accounts.length) return <p className={styles.lede}>There are no open accounts yet.</p>

  async function unlink(a: Account) {
    const ok = await confirm({ title: `Unlink ${a.name}?`, body: `It stops downloading from ${providerName(a.account_sync_source)}. Every transaction stays. You can link it again later.`, confirmLabel: 'Unlink', danger: true })
    if (!ok) return
    try {
      await unlinkAccount(a.id)
      toast(`Unlinked ${a.name}`)
    } catch (e) {
      toast(message(e), { tone: 'error' })
    }
  }

  return (
    <div>
      {accounts.map((a) => {
        const linked = isLinked(a)
        const problem = syncProblem(a)
        const busy = syncing.includes(a.id)
        return (
          <div key={a.id} className={styles.item}>
            <div className={styles.line}>
              <span className={styles.text}>
                <b><Link to={`/accounts/${a.id}`}>{a.name}</Link></b>
                <span>
                  {linked
                    ? `${providerName(a.account_sync_source)}${a.bankName ? `, ${a.bankName}` : ''}. ${busy ? 'Downloading now.' : when(a.last_sync) ? `Last download ${when(a.last_sync)}.` : 'Not downloaded yet.'}`
                    : `Not linked. ${a.offbudget ? 'Off budget' : 'On budget'}.`}
                </span>
                {problem && <span className={styles.trouble}><Icon name="warn" size={14} />{problem}.</span>}
              </span>
              {linked ? (
                <>
                  <span className={cx(styles.chip, problem ? styles.bad : styles.ok)}>{problem ? 'Needs attention' : 'Linked'}</span>
                  {ready && <Button isPending={busy} isDisabled={syncing.length > 0 && !busy} onPress={() => void syncBank(all, [a.id])}><Icon name="sync" size={16} />Sync now</Button>}
                  <Button variant="quiet" aria-expanded={settings === a.id} onPress={() => setSettings(settings === a.id ? null : a.id)}>Settings</Button>
                  <Button variant="quiet" onPress={() => void unlink(a)}>Unlink</Button>
                </>
              ) : (
                ready && <Button onPress={() => onLink(a.id)}>Link</Button>
              )}
            </div>
            {settings === a.id && linked && <SyncSettings account={a} onClose={() => setSettings(null)} />}
          </div>
        )
      })}
    </div>
  )
}

// ---- per-account settings (Actual's "bank sync settings": field mapping and options) ----

const mappable: { field: 'date' | 'payee' | 'notes'; label: string; from: string[] }[] = [
  { field: 'date', label: 'Date', from: ['date', 'bookingDate', 'valueDate', 'postedDate', 'transactedDate'] },
  { field: 'payee', label: 'Payee', from: ['payeeName', 'creditorName', 'debtorName', 'remittanceInformationUnstructured', 'remittanceInformationUnstructuredArrayString', 'remittanceInformationStructured', 'remittanceInformationStructuredArrayString', 'additionalInformation', 'paymentData.payer.accountNumber', 'paymentData.payer.documentNumber.value', 'paymentData.payer.name', 'paymentData.receiver.accountNumber', 'paymentData.receiver.documentNumber.value', 'paymentData.receiver.name', 'merchant.name', 'merchant.businessName', 'merchant.cnpj'] },
  { field: 'notes', label: 'Notes', from: ['notes', 'remittanceInformationUnstructured', 'remittanceInformationUnstructuredArrayString', 'remittanceInformationStructured', 'remittanceInformationStructuredArrayString', 'additionalInformation', 'category', 'paymentData.payer.accountNumber', 'paymentData.payer.documentNumber.value', 'paymentData.payer.name', 'paymentData.receiver.accountNumber', 'paymentData.receiver.documentNumber.value', 'paymentData.receiver.name', 'merchant.name', 'merchant.businessName', 'merchant.cnpj'] },
]
const byPath = (obj: unknown, path: string) => path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj)

type Direction = 'payment' | 'deposit'
const toggles = [
  { key: 'sync-import-pending', label: 'Import pending transactions', hint: 'Ones the bank has not settled yet. They may change or vanish.', fallback: true },
  { key: 'sync-import-notes', label: 'Import notes', hint: 'Fill the notes from the bank\'s description.', fallback: true },
  { key: 'sync-reimport-deleted', label: 'Bring back deleted transactions', hint: 'If you delete a downloaded transaction, download it again next time.', fallback: true },
  { key: 'sync-import-transactions', label: 'Import transactions', hint: 'Turn off to only follow the balance, for investment accounts.', fallback: true },
  { key: 'sync-update-dates', label: 'Update dates', hint: 'Let the bank\'s date replace the date on a matched transaction.', fallback: false },
] as const

function SyncSettings({ account, onClose }: { account: Account; onClose: () => void }) {
  const { data: prefs } = usePrefs()
  const pref = (key: string) => (prefs as Record<string, string | undefined> | undefined)?.[`${key}-${account.id}`]
  const [direction, setDirection] = useState<Direction>('payment')
  const [mappings, setMappings] = useState<Mappings>(() => {
    try {
      return mappingsFromString(pref('custom-sync-mappings') ?? mappingsToString(defaultMappings))
    } catch {
      return defaultMappings
    }
  })
  const [flags, setFlags] = useState<Record<string, boolean>>(() => Object.fromEntries(toggles.map((t) => [t.key, String(pref(t.key) ?? t.fallback) === 'true'])))
  const [busy, setBusy] = useState(false)

  // The newest downloaded transaction in this direction shows what the bank actually sends.
  const sample = useQuery({
    queryKey: ['bank-sync-sample', account.id, direction],
    queryFn: async () => {
      const query = q('transactions').filter({ account: account.id, amount: direction === 'payment' ? { $lte: 0 } : { $gt: 0 }, raw_synced_data: { $ne: null } }).options({ splits: 'none' }).orderBy({ date: 'desc' }).select('raw_synced_data').limit(1)
      const { data } = (await send('query', query.serialize())) as { data: { raw_synced_data: string }[] }
      try {
        return data[0] ? (JSON.parse(data[0].raw_synced_data) as unknown) : null
      } catch {
        return null
      }
    },
  })

  async function save() {
    setBusy(true)
    try {
      const next: Record<string, string> = { 'custom-sync-mappings': mappingsToString(mappings), ...Object.fromEntries(toggles.map((t) => [t.key, String(flags[t.key])])) }
      for (const [key, value] of Object.entries(next)) {
        if (pref(key) !== value) await mutate('preferences/save', { id: `${key}-${account.id}` as keyof SyncedPrefs, value })
      }
      toast(`Saved bank sync settings for ${account.name}`)
      onClose()
    } catch {
      setBusy(false) // mutate already showed the error
    }
  }

  const current = mappings.get(direction) ?? new Map<string, string>()
  return (
    <div className={styles.panel}>
      <div className={styles.split}>
        <div className={styles.stack}>
          <div className={styles.head}>
            <h3>Which bank field fills what</h3>
            <Select aria-label="Kind of transaction" items={[{ id: 'payment', label: 'For payments' }, { id: 'deposit', label: 'For deposits' }]} value={direction} onChange={setDirection} />
          </div>
          {sample.isPending ? <Skeleton height={40} /> : !sample.data ? (
            <p className={styles.lede}>Nothing has been downloaded for {direction === 'payment' ? 'a payment' : 'a deposit'} yet, so there are no bank fields to choose from. Sync once, then come back.</p>
          ) : (
            mappable.map((m) => {
              const items = m.from.map((f) => ({ f, v: byPath(sample.data, f) })).filter((x) => x.v !== undefined).map((x) => ({ id: x.f, label: `${x.f}: ${String(x.v).slice(0, 40)}` }))
              return <Select key={m.field} label={m.label} items={items} value={current.get(m.field) ?? null} isDisabled={!items.length} placeholder="The bank sends nothing usable" onChange={(v) => setMappings(new Map(mappings).set(direction, new Map(current).set(m.field, v)))} />
            })
          )}
        </div>
        <div className={styles.stack}>
          <h3>Options</h3>
          {toggles.map((t) => (
            <Switch key={t.key} isSelected={flags[t.key]} onChange={(on) => setFlags({ ...flags, [t.key]: on })}>
              <span className={styles.opt}><b>{t.label}</b><span>{t.hint}</span></span>
            </Switch>
          ))}
        </div>
      </div>
      <div className={styles.actions}>
        <Button variant="quiet" onPress={onClose}>Cancel</Button>
        <Button variant="accent" isPending={busy} onPress={() => void save()}>Save settings</Button>
      </div>
    </div>
  )
}

// ---- linking ----

const countries = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IE', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'GB']
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
const countryItems = countries.map((id) => ({ id, label: regionNames.of(id) ?? id })).sort((a, b) => a.label.localeCompare(b.label))

const NEW_ON = 'new:on'
const NEW_OFF = 'new:off'

/** Provider, then (GoCardless) your bank and its consent page, then which bank account goes with which local account. */
function LinkFlow({ accounts, status, start, onClose }: { accounts: Account[]; status?: Record<ProviderId, { configured: boolean }>; start: { provider?: ProviderId; account?: string }; onClose: () => void }) {
  const go = useGo()
  const usable = providers.filter((p) => status?.[p.id].configured)
  const [provider, setProvider] = useState<ProviderId | null>(start.provider ?? (usable.length === 1 ? usable[0].id : null))
  const [country, setCountry] = useState<string | null>(null)
  const [bank, setBank] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [externals, setExternals] = useState<External[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chosen, setTargets] = useState<Record<string, string>>({})
  const [progress, setProgress] = useState<{ done: number; failed: Record<string, string> } | null>(null)
  const forAccount = accounts.find((a) => a.id === start.account)

  const banks = useQuery({ queryKey: ['gocardless-banks', country], queryFn: () => listBanks(country!), enabled: provider === 'goCardless' && !!country })
  const listed = useQuery({ queryKey: ['bank-sync-accounts', provider], queryFn: () => listAccounts(provider as 'simpleFin' | 'pluggyai'), enabled: provider === 'simpleFin' || provider === 'pluggyai' })
  const found = provider === 'goCardless' ? externals : (listed.data ?? null)
  useEffect(() => () => stopAuthorizing(), [])

  async function consent() {
    if (!bank) return
    setError(null)
    setWaiting(true)
    const tab = window.open('about:blank', '_blank') // inside the click, so the browser allows it
    try {
      setExternals(await authorizeBank(bank, tab))
    } catch (e) {
      setError(message(e))
    } finally {
      setWaiting(false)
    }
  }

  // When linking was started from one account and the bank offers exactly one, they are paired up front.
  const targets: Record<string, string> = { ...(found?.length === 1 && forAccount && !isLinked(forAccount) ? { [found[0].key]: forAccount.id } : null), ...chosen }
  const free = accounts.filter((a) => !a.closed && !isLinked(a))
  const targetItems = [{ id: '', label: 'Do not link' }, { id: NEW_ON, label: 'New account, on budget' }, { id: NEW_OFF, label: 'New account, off budget' }, ...free.map((a) => ({ id: a.id, label: `Existing: ${a.name}` }))]
  const takenBy = (e: External) => accounts.find((a) => a.account_id === e.account.account_id && isLinked(a))
  const picks = (found ?? []).filter((e) => targets[e.key] && !takenBy(e))
  const existing = picks.map((e) => targets[e.key]).filter((t) => t !== NEW_ON && t !== NEW_OFF)
  const clash = new Set(existing).size !== existing.length

  async function link() {
    const state = { done: 0, failed: {} as Record<string, string> }
    setProgress({ ...state })
    for (const ext of picks) {
      const t = targets[ext.key]
      try {
        await linkAccount(ext, t === NEW_ON || t === NEW_OFF ? { offBudget: t === NEW_OFF } : { upgradingId: t })
      } catch (e) {
        state.failed[ext.key] = message(e)
      }
      state.done++
      setProgress({ done: state.done, failed: { ...state.failed } })
    }
    const ok = picks.length - Object.keys(state.failed).length
    if (ok) toast(`Linked ${ok === 1 ? '1 account' : `${ok} accounts`} and downloaded their transactions`)
    if (!Object.keys(state.failed).length) {
      onClose()
      if (forAccount && picks.length === 1) go(`/accounts/${forAccount.id}`)
    }
  }
  const linkingNow = !!progress && progress.done < picks.length

  return (
    <FormSection title={forAccount ? `Link ${forAccount.name}` : 'Link a bank account'}>
      <div className={styles.steps}>
        <div className={styles.step}>
          <h3><span className={styles.n}>1</span>Provider</h3>
          <div className={styles.choices}>
            {providers.map((p) => {
              const on = !!status?.[p.id].configured
              return (
                <button key={p.id} type="button" className={styles.choice} aria-pressed={provider === p.id} disabled={!on || waiting || linkingNow} onClick={() => { setProvider(p.id); setExternals(null); setError(null); setTargets({}); setProgress(null) }}>
                  <b>{p.name}</b>
                  <span>{on ? p.where : 'Not set up'}</span>
                </button>
              )
            })}
          </div>
        </div>

        {provider === 'goCardless' && !externals && (
          <div className={styles.step}>
            <h3><span className={styles.n}>2</span>Your bank</h3>
            <div className={styles.fields}>
              <Combobox label="Country" placeholder="Choose a country" items={countryItems} value={country} onChange={(c) => { setCountry(c); setBank(null) }} />
              <Combobox label="Bank" placeholder={!country ? 'Choose a country first' : banks.isPending ? 'Loading banks' : 'Choose your bank'} items={(banks.data ?? []).map((b) => ({ id: b.id, label: b.name }))} value={bank} onChange={setBank} isDisabled={!banks.data?.length} />
            </div>
            {banks.isError && <Problem>{message(banks.error)}</Problem>}
            {waiting ? (
              <p className={styles.waiting}><span className={styles.pulse} />Waiting for your bank. Approve access in the tab that just opened, then come back here. This can take a minute.</p>
            ) : (
              <p className={styles.lede}>Your bank's own page opens in a new tab and asks you to approve read-only access for 90 days. Actual never sees your bank password.</p>
            )}
            <div className={styles.actions}>
              {waiting ? <Button onPress={() => { stopAuthorizing(); setWaiting(false) }}>Stop waiting</Button> : <Button variant="accent" isDisabled={!bank} onPress={() => void consent()}>Continue at your bank<Icon name="right" size={16} /></Button>}
            </div>
          </div>
        )}

        {provider && provider !== 'goCardless' && listed.isPending && <div className={styles.step}><Skeleton height={48} /><Skeleton height={48} /></div>}
        {provider && provider !== 'goCardless' && listed.isError && <div className={styles.step}><Problem>{message(listed.error)}</Problem><div className={styles.actions}><Button onPress={() => void listed.refetch()}>Try again</Button></div></div>}
        {error && <Problem>{error}</Problem>}

        {found && (
          <div className={styles.step}>
            <h3><span className={styles.n}>{provider === 'goCardless' ? 3 : 2}</span>Accounts at {providerName(provider)}</h3>
            {found.length === 0 ? <p className={styles.lede}>{providerName(provider)} lists no accounts for these credentials.</p> : found.map((ext) => {
              const taken = takenBy(ext)
              return (
                <div key={ext.key} className={styles.line}>
                  <span className={styles.text}>
                    <b>{ext.name}</b>
                    <span>{ext.institution}{ext.balance != null && <> · <span data-money="">{money(Math.round(ext.balance * 100))}</span></>}</span>
                    {progress?.failed[ext.key] && <span className={styles.trouble}><Icon name="warn" size={14} />{progress.failed[ext.key]}</span>}
                  </span>
                  {taken ? <span className={cx(styles.chip, styles.ok)}>Linked to {taken.name}</span> : <Select aria-label={`Link ${ext.name} to`} items={targetItems} value={targets[ext.key] ?? ''} onChange={(t) => setTargets({ ...targets, [ext.key]: t })} className={styles.target} />}
                </div>
              )
            })}
            {clash && <Problem>Two bank accounts point at the same account here. Give each its own.</Problem>}
          </div>
        )}
      </div>
      <div className={styles.actions}>
        <Button variant="quiet" isDisabled={linkingNow} onPress={onClose}>{progress && !linkingNow ? 'Done' : 'Cancel'}</Button>
        {found && found.length > 0 && <Button variant="accent" isDisabled={!picks.length || clash} isPending={linkingNow} onPress={() => void link()}>{linkingNow ? `Linking ${progress.done + 1} of ${picks.length}` : `Link ${picks.length === 1 ? '1 account' : `${picks.length} accounts`}`}</Button>}
      </div>
    </FormSection>
  )
}
