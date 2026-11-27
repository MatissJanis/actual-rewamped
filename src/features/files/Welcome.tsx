import { useRef, useState } from 'react'
import { createBudget, createDemoBudget, deleteBudget, downloadBudget, duplicateBudget, importBudget, openBudget, uploadClosedBudget, useAllFiles, useServer } from '../../data'
import type { BudgetFileInfo, FileState, ImportProgress, ImportType } from '../../data'
import { Button, Card, CardRow, Dialog, DialogActions, Icon, Logo, Menu, MenuItem, MenuSeparator, MenuTrigger, Meter, PageHeader, Pane, Skeleton, TextField, confirm, cx, toast } from '../../ui'
import type { IconName } from '../../ui'
import { EnterKeyDialog } from './KeyDialogs'
import { ServerPanel } from './ServerPanel'
import styles from './Welcome.module.css'
import { fileProblem } from './errors'

type Busy = null | 'demo' | 'new' | 'import' | string // a file key while it opens, downloads or uploads

const badge: Record<FileState, { label: string; icon: IconName; hint: string }> = {
  local: { label: 'This browser only', icon: 'files', hint: 'Saved in this browser and nowhere else.' },
  synced: { label: 'Synced', icon: 'cloud', hint: 'In this browser and on the server.' },
  remote: { label: 'On the server', icon: 'download', hint: 'Not in this browser yet. Open it to download.' },
  detached: { label: 'Out of step with server', icon: 'warn', hint: 'Sync was reset from another device. Download the server version, or open this copy and upload it.' },
  broken: { label: 'Missing on server', icon: 'warn', hint: 'It used to sync, but the server no longer has it. Open it and upload it again.' },
  unknown: { label: 'Synced, server not checked', icon: 'cloud', hint: 'It syncs with a server that cannot be asked right now. You can still open it.' },
}

const importKinds: { type: ImportType; label: string; hint: string; accept: string }[] = [
  { type: 'ynab4', label: 'From YNAB4', hint: '.zip', accept: '.zip' },
  { type: 'ynab5', label: 'From nYNAB', hint: '.json', accept: '.json' },
  { type: 'actual', label: 'From an Actual export', hint: '.zip', accept: '.zip,.blob' },
]
const stepNames: Record<string, string> = { accounts: 'accounts', categories: 'categories', payees: 'payees', 'payee-locations': 'payee locations', tags: 'tags', transactions: 'transactions', 'scheduled-transactions': 'schedules', budgets: 'budget amounts', finishing: 'finishing touches' }

/** The gate shown when no budget is open: every budget in this browser and on the server, ways to start one, and the sync server. */
export function Welcome() {
  const files = useAllFiles()
  const { data: server } = useServer()
  const [busy, setBusy] = useState<Busy>(null)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [unlock, setUnlock] = useState<BudgetFileInfo | null>(null)
  const [copying, setCopying] = useState<BudgetFileInfo | null>(null)
  const [copyName, setCopyName] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const importType = useRef<ImportType>('actual')
  const signedIn = server?.status === 'signed-in'

  function run(what: Exclude<Busy, null>, job: () => Promise<unknown>, done?: string) {
    setBusy(what)
    job()
      .then(() => done && toast(done))
      .catch((e: unknown) => toast(fileProblem(e), { tone: 'error' }))
      .finally(() => setBusy(null)) // opening unmounts this screen, which makes this a no-op
  }

  function open(f: BudgetFileInfo) {
    if (f.id) return run(f.key, () => openBudget(f.id!))
    if (f.needsKey) return setUnlock(f)
    run(f.key, () => downloadBudget(f.cloudFileId!))
  }

  async function remove(f: BudgetFileInfo, where: 'local' | 'server' | 'both') {
    const body = {
      local: f.state === 'local' ? 'It exists only in this browser, so it will be gone for good. Export it first if you may want it back.' : 'Only the copy in this browser is removed. The budget stays on the server and you can download it again.',
      server: 'It is deleted from the server for every device. Devices that already downloaded it keep their copy but can no longer sync it.',
      both: 'It is deleted from this browser and from the server. Other devices keep the copy they already have but can no longer sync it.',
    }[where]
    const ok = await confirm({ title: `Delete "${f.name}"?`, body, confirmLabel: where === 'local' ? 'Delete from this browser' : where === 'server' ? 'Delete from server' : 'Delete everywhere', danger: true })
    if (!ok) return
    run(f.key, () => deleteBudget({ id: where === 'server' ? undefined : f.id, cloudFileId: where === 'local' ? undefined : f.cloudFileId }), `Deleted "${f.name}"`)
  }

  function pickImport(type: ImportType) {
    importType.current = type
    picker.current!.accept = importKinds.find((k) => k.type === type)!.accept
    picker.current!.click()
  }
  function onPicked(file: File | undefined) {
    if (!file) return
    setProgress(null)
    run('import', () => importBudget(importType.current, file, setProgress))
  }

  const working = busy !== null
  return (
    <div className={styles.page}>
      <div className={styles.brand}><Logo />Actual</div>
      <PageHeader
        kicker="Private. Local first. Yours."
        title="Welcome"
        mega
        hero={
          <Card hero aria-hidden>
            <CardRow><span className={styles.cardLabel}>Every cent, a job</span></CardRow>
            <div className={styles.cardBig}>Actual</div>
            <CardRow className={styles.cardFoot}>
              <span>{signedIn ? `Syncing with ${server.url!.replace(/^https?:\/\//, '')}` : 'Budgets stay in this browser'}</span>
              <Icon name={signedIn ? 'cloud' : 'lock'} size={22} />
            </CardRow>
          </Card>
        }
      >
        Give every bit of your money a purpose. Open a budget, start a fresh one, or look around with sample data first.
      </PageHeader>

      <Pane main className={styles.pane}>
        <h2 className={styles.heading}>Your budgets</h2>
        {!files ? (
          <div className={styles.list}><Skeleton height={56} /></div>
        ) : files.length ? (
          <ul className={styles.list}>
            {files.map((f) => {
              const b = badge[f.state]
              return (
                <li key={f.key} className={styles.row}>
                  <button type="button" className={styles.file} disabled={working} onClick={() => open(f)}>
                    <span className={cx(styles.tile, styles[f.state])}><Icon name={f.state === 'remote' ? 'cloud' : 'files'} size={20} /></span>
                    <span className={styles.fileName}>{f.name}</span>
                    <span className={cx(styles.badge, styles[f.state])} title={b.hint}>
                      <Icon name={b.icon} size={14} />{b.label}
                      {f.encrypted && <Icon name="lock" size={14} aria-label="Encrypted" aria-hidden={false} role="img" />}
                    </span>
                    <span className={styles.open}>{busy === f.key ? 'Working' : f.id ? 'Open' : 'Download'}<Icon name="right" size={16} /></span>
                  </button>
                  <MenuTrigger>
                    <Button variant="quiet" iconOnly aria-label={`Options for ${f.name}`} isDisabled={working} className={styles.more}><Icon name="more" /></Button>
                    <Menu placement="bottom end">
                      <MenuItem icon={f.id ? 'right' : 'download'} onAction={() => open(f)}>{f.id ? 'Open' : 'Download and open'}</MenuItem>
                      {f.id && f.state === 'local' && signedIn && <MenuItem icon="upload" onAction={() => run(f.key, () => uploadClosedBudget(f.id!), `"${f.name}" is now on the server`)}>Upload to server</MenuItem>}
                      {f.id && f.state === 'detached' && <MenuItem icon="download" onAction={() => run(f.key, () => downloadBudget(f.cloudFileId!, f.id))}>Replace with server version</MenuItem>}
                      {f.id && <MenuItem icon="copy" onAction={() => (setCopyName(`${f.name} copy`), setCopying(f))}>Duplicate</MenuItem>}
                      <MenuSeparator />
                      {f.id && <MenuItem icon="trash" danger onAction={() => void remove(f, 'local')}>{f.state === 'local' ? 'Delete' : 'Remove from this browser'}</MenuItem>}
                      {f.cloudFileId && signedIn && f.state !== 'broken' && f.state !== 'local' && <MenuItem icon="trash" danger onAction={() => void remove(f, f.id ? 'both' : 'server')}>{f.id ? 'Delete everywhere' : 'Delete from server'}</MenuItem>}
                    </Menu>
                  </MenuTrigger>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className={styles.none}>No budgets {signedIn ? 'here or on the server' : 'in this browser'} yet. Start one below; it takes a second.</p>
        )}

        {busy === 'import' ? (
          <div className={styles.importing} role="status">
            <b>Importing {progress ? stepNames[progress.step] ?? progress.step : 'your budget'}{progress && progress.total > 0 ? ` (${progress.current} of ${progress.total})` : ''}</b>
            <Meter value={progress?.done ?? 0.02} label="Import progress" />
          </div>
        ) : naming ? (
          <form
            className={styles.actions}
            onSubmit={(e) => {
              e.preventDefault()
              run('new', () => createBudget(name.trim() || undefined))
            }}
          >
            <TextField aria-label="Budget name" placeholder="My Finances" value={name} onChange={setName} autoFocus className={styles.nameField} />
            <Button type="submit" variant="accent" isPending={busy === 'new'} isDisabled={working && busy !== 'new'}>Create budget</Button>
            <Button variant="quiet" onPress={() => setNaming(false)} isDisabled={working}>Cancel</Button>
          </form>
        ) : (
          <div className={styles.actions}>
            <Button variant="accent" onPress={() => setNaming(true)} isDisabled={working}><Icon name="plus" />New budget</Button>
            <Button onPress={() => run('demo', createDemoBudget)} isPending={busy === 'demo'} isDisabled={working && busy !== 'demo'}>
              {busy !== 'demo' && <Icon name="sparkle" />}
              {busy === 'demo' ? 'Building the demo budget' : 'Try the demo budget'}
            </Button>
            <MenuTrigger>
              <Button isDisabled={working}><Icon name="upload" />Import<Icon name="down" size={14} /></Button>
              <Menu>
                {importKinds.map((k) => <MenuItem key={k.type} icon="files" hint={k.hint} onAction={() => pickImport(k.type)}>{k.label}</MenuItem>)}
              </Menu>
            </MenuTrigger>
          </div>
        )}
        <input ref={picker} type="file" hidden aria-label="Budget file to import" onChange={(e) => (onPicked(e.currentTarget.files?.[0]), (e.currentTarget.value = ''))} />
      </Pane>

      <Pane className={styles.pane}>
        <h2 className={styles.heading}>Sync server</h2>
        <ServerPanel />
      </Pane>

      <EnterKeyDialog isOpen={!!unlock} onClose={() => setUnlock(null)} cloudFileId={unlock?.cloudFileId} name={unlock?.name} onUnlocked={() => unlock && run(unlock.key, () => downloadBudget(unlock.cloudFileId!))} />
      <Dialog title="Duplicate budget" width={420} isOpen={!!copying} onOpenChange={(o) => !o && setCopying(null)}>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const f = copying!
            setCopying(null)
            run(f.key, () => duplicateBudget(f.id!, copyName.trim()), `Copied to "${copyName.trim()}"`)
          }}
        >
          <TextField label="Name of the copy" description="The copy is saved in this browser only." value={copyName} onChange={setCopyName} autoFocus />
          <DialogActions>
            <Button variant="quiet" onPress={() => setCopying(null)}>Cancel</Button>
            <Button type="submit" variant="accent" isDisabled={!copyName.trim()}>Duplicate</Button>
          </DialogActions>
        </form>
      </Dialog>
    </div>
  )
}
