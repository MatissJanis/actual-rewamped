import { useState } from 'react'
import type { FeatureFlag } from '@actual-app/core/types/prefs'
import { closeBudget, exportBudget, invalidateAll, mutate, signOut, useBudgetFile, usePrefs, useServer } from '../../data'
import { send } from '../../engine'
import { Button, Dialog, DialogActions, FormRow, FormSection, Icon, Switch, TextField, notify, toast } from '../../ui'
import { MakeKeyDialog } from '../files/KeyDialogs'
import { ServerPanel } from '../files/ServerPanel'
import { fileProblem, serverProblem } from '../files/errors'
import { confirmResetSync } from '../files/resetSync'
import styles from './Settings.module.css'
import { setPref } from './prefs'

const fail = (e: unknown) => toast(fileProblem(e), { tone: 'error' })

function OpenIdDialog({ isOpen, onClose, serverUrl }: { isOpen: boolean; onClose: () => void; serverUrl: string }) {
  const [issuer, setIssuer] = useState('')
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit() {
    setBusy(true)
    setError(null)
    try {
      const res = await send('enable-openid', { openId: { selectedProvider: 'other', discoveryURL: issuer.trim(), client_id: clientId.trim(), client_secret: secret, server_hostname: serverUrl } })
      if (res && 'error' in res && res.error) throw new Error(res.error)
      setSecret('')
      onClose()
      await signOut() // sessions made with the password end; the next sign-in goes through the provider
      toast('OpenID is on. Sign in again through your provider.')
    } catch (e) {
      setError(serverProblem(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog title="Sign in with OpenID" isOpen={isOpen} onOpenChange={(o) => !o && onClose()} width={480}>
      <form className={styles.dialogForm} onSubmit={(e) => (e.preventDefault(), void submit())}>
        <p className={styles.dialogText}>Hand sign-in over to an OpenID provider (Keycloak, Authentik, Auth0, ...). Register this app there with the redirect address <b>{serverUrl}/openid/callback</b>. Everyone is signed out and signs in through the provider from then on.</p>
        <TextField label="Discovery URL (issuer)" placeholder="https://id.example.com/realms/home" value={issuer} onChange={setIssuer} autoFocus />
        <TextField label="Client ID" value={clientId} onChange={setClientId} autoComplete="off" />
        <TextField label="Client secret" type="password" value={secret} onChange={setSecret} autoComplete="off" isInvalid={!!error} errorMessage={error ?? undefined} />
        <DialogActions>
          <Button variant="quiet" onPress={onClose}>Cancel</Button>
          <Button type="submit" variant="accent" isPending={busy} isDisabled={!issuer.trim() || !clientId.trim() || !secret}>Turn on OpenID</Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

function PasswordInsteadDialog({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function submit() {
    setBusy(true)
    setError(null)
    try {
      const res = await send('enable-password', { password })
      if (res && 'error' in res && res.error) throw new Error(res.error)
      setPassword('')
      onClose()
      await signOut()
      toast('Password sign-in is back. Sign in with the new password.')
    } catch (e) {
      setError(serverProblem(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog title="Go back to a password" isOpen={isOpen} onOpenChange={(o) => !o && onClose()} width={440}>
      <form className={styles.dialogForm} onSubmit={(e) => (e.preventDefault(), void submit())}>
        <p className={styles.dialogText}>OpenID is turned off and the server is protected by one shared password again. Every user except the server owner is removed, and everyone is signed out.</p>
        <TextField label="New server password" type="password" autoComplete="new-password" value={password} onChange={setPassword} autoFocus isInvalid={!!error} errorMessage={error ?? undefined} />
        <DialogActions>
          <Button variant="quiet" onPress={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" isPending={busy} isDisabled={!password}>Turn off OpenID</Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

/** The sync server, who is signed in, how they sign in, and end-to-end encryption. */
export function SyncAndSecurity() {
  const { data: file } = useBudgetFile()
  const { data: server } = useServer()
  const [dialog, setDialog] = useState<'key' | 'openid' | 'password' | null>(null)
  const signedIn = server?.status === 'signed-in'
  const openId = !!server?.loginMethods.some((m) => m.method === 'openid' && m.active)
  const canAdmin = signedIn && (!server.multiuser || server.user?.permission === 'ADMIN')
  const encrypted = !!file?.encryptKeyId

  return (
    <>
      <FormSection title="Sync server">
        <div className={styles.block}><ServerPanel /></div>
        {canAdmin && (
          <FormRow label="Sign-in method" description={openId ? 'People sign in through your OpenID provider, each with their own account.' : 'One shared password protects the server. OpenID lets each person sign in with their own account.'}>
            <Button onPress={() => setDialog(openId ? 'password' : 'openid')}>{openId ? 'Go back to a password' : 'Set up OpenID'}</Button>
          </FormRow>
        )}
      </FormSection>
      <FormSection title="End-to-end encryption">
        <FormRow
          label={encrypted ? 'Encryption is on' : 'Encryption is off'}
          description={
            !signedIn || !file?.cloudFileId
              ? 'Encryption protects the copy of a budget on a sync server. Connect a server and upload this budget to use it.'
              : encrypted
                ? 'This budget is encrypted in your browser before it is sent, so the server stores data it cannot read. Changing the key resets sync.'
                : 'The server can currently read this budget. Turn encryption on to protect it with a password only you know.'
          }
        >
          <Button isDisabled={!signedIn || !file?.cloudFileId} onPress={() => setDialog('key')}><Icon name={encrypted ? 'key' : 'lock'} />{encrypted ? 'Change key' : 'Turn on encryption'}</Button>
        </FormRow>
      </FormSection>
      <MakeKeyDialog isOpen={dialog === 'key'} onClose={() => setDialog(null)} changing={encrypted} />
      {server?.url && <OpenIdDialog isOpen={dialog === 'openid'} onClose={() => setDialog(null)} serverUrl={server.url} />}
      <PasswordInsteadDialog isOpen={dialog === 'password'} onClose={() => setDialog(null)} />
    </>
  )
}

/** Export, the repair tools, and the way out of the file. */
export function DataAndAdvanced() {
  const { data: file } = useBudgetFile()
  const { data: server } = useServer()
  const [busy, setBusy] = useState<string | null>(null)
  const run = (name: string, job: () => Promise<unknown>) => {
    setBusy(name)
    void job().catch(fail).finally(() => setBusy(null))
  }

  async function fixSplits() {
    const r = await mutate('tools/fix-split-transactions')
    const fixed = [
      [r.numBlankPayees, 'split parts given their parent payee'],
      [r.numCleared, 'split parts matched to their parent cleared state'],
      [r.numDeleted, 'orphaned split parts removed'],
      [r.numTransfersFixed, 'transfers cleared of a category they should not have'],
      [r.numNonParentErrorsFixed, 'stale split errors removed'],
      [r.numParentTransactionsWithCategoryFixed, 'split parents cleared of a category'],
    ].filter(([n]) => (n as number) > 0).map(([n, what]) => `${n} ${what}`)
    const mismatched = r.mismatchedSplits.length
    notify({
      id: 'fix-splits',
      tone: mismatched ? 'warning' : 'info',
      title: fixed.length ? 'Split transactions repaired' : 'No split problems found',
      message: [fixed.length ? `Fixed: ${fixed.join(', ')}.` : 'Every split transaction is consistent.', mismatched ? `${mismatched} split ${mismatched === 1 ? 'transaction has' : 'transactions have'} parts that do not add up to the total. Those need fixing by hand.` : ''].join(' ').trim(),
    })
  }

  return (
    <>
      <FormSection title="Data">
        <FormRow label="Export" description="Download this budget as a zip: the database (db.sqlite) and its metadata. Import it again from the budget list with Import, From an Actual export. An encrypted budget is exported unencrypted.">
          <Button isPending={busy === 'export'} onPress={() => run('export', () => exportBudget(file?.budgetName ?? 'budget').then(() => toast('Export downloaded')))}><Icon name="download" />Export budget</Button>
        </FormRow>
        <FormRow label="Switch budget" description="Close this budget and go back to the list to open, import or create another.">
          <Button onPress={() => run('close', closeBudget)}><Icon name="exit" />Close budget</Button>
        </FormRow>
      </FormSection>
      <FormSection title="Advanced">
        <FormRow label="Budget ID" description="Identifies this file in this browser.">
          <code className={styles.mono}>{file?.id}</code>
        </FormRow>
        {file?.cloudFileId && (
          <FormRow label="Sync ID" description="Identifies this file on the server.">
            <code className={styles.mono}>{file.cloudFileId}</code>
          </FormRow>
        )}
        <FormRow label="Reset budget cache" description="Recalculate every budget number from your transactions. Use it if budget values look wrong. No data changes.">
          <Button isPending={busy === 'cache'} onPress={() => run('cache', () => mutate('reset-budget-cache').then(() => toast('Budget cache rebuilt')))}>Reset cache</Button>
        </FormRow>
        <FormRow label="Repair split transactions" description="Find and fix splits that lost their parent, payee or cleared state, and report any whose parts do not add up.">
          <Button isPending={busy === 'splits'} onPress={() => run('splits', fixSplits)}>Repair splits</Button>
        </FormRow>
        <FormRow label="Reset sync" description={file?.cloudFileId && server?.status === 'signed-in' ? 'Make this copy the version on the server and start syncing from scratch. Other devices must download the budget again.' : 'Only for budgets that sync with a server you are signed in to.'}>
          <Button variant="danger" isDisabled={!file?.cloudFileId || server?.status !== 'signed-in'} isPending={busy === 'reset'} onPress={() => run('reset', confirmResetSync)}>Reset sync</Button>
        </FormRow>
      </FormSection>
    </>
  )
}

const flags: { flag: FeatureFlag; label: string; description: string; parent?: FeatureFlag }[] = [
  { flag: 'goalTemplatesEnabled', label: 'Goal templates', description: 'Budget automatically from #template notes on categories.' },
  { flag: 'goalTemplatesUIEnabled', label: 'Budget automations UI', description: 'Edit templates with a form instead of notes.', parent: 'goalTemplatesEnabled' },
  { flag: 'actionTemplating', label: 'Rule action templating', description: 'Use templates such as {{ payee }} in rule actions.' },
  { flag: 'formulaMode', label: 'Excel formula mode', description: 'Formula cards on the reports dashboard and formulas in rules.' },
  { flag: 'currency', label: 'Currency support', description: 'Adds currency settings above, and a symbol on every amount.' },
  { flag: 'mobileCalculator', label: 'Mobile calculator', description: 'A calculator keypad for amounts on small screens.' },
  { flag: 'newSidebarUI', label: 'Redesigned sidebar', description: "Actual's new sidebar. This app has its own navigation, so it has no effect here." },
  { flag: 'sankeyReport', label: 'Sankey report', description: 'A flow diagram of income into spending.' },
  { flag: 'balanceForecastReport', label: 'Balance forecast report', description: 'Projects account balances from your schedules.' },
  { flag: 'budgetAnalysisReport', label: 'Budget analysis report', description: 'Budgeted against spent over time.' },
  { flag: 'monteCarloReport', label: 'Monte Carlo analysis report', description: 'Simulates long-term outcomes for your net worth.' },
]

/** Actual's experimental feature switches. They are synced prefs (`flags.<name>`); other screens read them with `useFeatureFlag`. */
export function Experimental() {
  const { data: prefs = {} } = usePrefs()
  const on = (f: FeatureFlag) => prefs[`flags.${f}`] === 'true'
  return (
    <FormSection title="Experimental features">
      <p className={styles.warn}><Icon name="warn" size={16} /><span>These are unfinished in Actual itself and may change or lose data. Back up with Export before trying them. Turning one on here stores the same setting Actual uses, so it applies on your other devices too; not every one changes something in this app yet.</span></p>
      {flags.filter((f) => !f.parent || on(f.parent)).map((f) => (
        <div key={f.flag} className={f.parent ? styles.sub : undefined}>
          <FormRow label={f.label} description={f.description}>
            <Switch aria-label={f.label} isSelected={on(f.flag)} onChange={(v) => void setPref(`flags.${f.flag}`, String(v)).then(invalidateAll)} />
          </FormRow>
        </div>
      ))}
    </FormSection>
  )
}
