import { useEffect, useRef, useState } from 'react'
import { Button as AriaButton } from 'react-aria-components'
import { downloadBudget, queryClient, repairSync, syncNow, uploadBudget, useBudgetFile, useServer, useSyncState } from '../../data'
import { Button, Icon, Popover, PopoverTrigger, confirm, cx, dismissNotice, notify, toast, useGo } from '../../ui'
import { EnterKeyDialog } from './KeyDialogs'
import styles from './SyncChip.module.css'
import { fileProblem } from './errors'
import { confirmResetSync } from './resetSync'
import { describeSync } from './syncStatus'
import type { SyncActionId } from './syncStatus'

/** The shell's sync indicator: live state, a plain explanation, and the way out of whatever is wrong. */
export function SyncChip() {
  const { data: file } = useBudgetFile()
  const { data: server } = useServer()
  const sync = useSyncState()
  const go = useGo()
  const [askKey, setAskKey] = useState(false)
  const [busy, setBusy] = useState<SyncActionId | null>(null)
  const status = describeSync(file, server, sync)

  async function act(id: SyncActionId) {
    switch (id) {
      case 'sync':
        await queryClient.invalidateQueries({ queryKey: ['server'] }) // also re-checks that the server answers
        return syncNow()
      case 'upload':
        await uploadBudget()
        return toast('Budget uploaded. It now syncs with the server.')
      case 'reset':
        return void (await confirmResetSync())
      case 'repair':
        return repairSync()
      case 'revert':
        if (!file?.cloudFileId || !(await confirm({ title: 'Revert to the server version?', body: 'The copy in this browser is replaced with the one on the server. Changes made here since the last successful sync are lost.', confirmLabel: 'Revert', danger: true }))) return
        return downloadBudget(file.cloudFileId, file.id)
      case 'enter-key':
        return setAskKey(true)
      case 'encryption':
      case 'server':
        return go('/settings#sync')
      case 'reload':
        return location.reload()
    }
  }
  const run = (id: SyncActionId) => {
    setBusy(id)
    return act(id)
      .catch((e: unknown) => toast(fileProblem(e), { tone: 'error' }))
      .finally(() => setBusy(null))
  }

  // Problems that need a decision also get a notice, so they are not missed behind a small red dot.
  const noticeKey = status.notice ? `${status.title}` : null
  const latest = useRef({ status, act })
  useEffect(() => void (latest.current = { status, act }))
  useEffect(() => {
    if (!noticeKey) return void dismissNotice('sync-problem')
    const { status } = latest.current
    const [first, second] = status.actions
    const button = (a?: (typeof status.actions)[number]) => a && { label: a.label, run: () => latest.current.act(a.id) }
    notify({ id: 'sync-problem', tone: 'error', title: status.title, message: status.text, action: button(first), secondary: button(second) })
  }, [noticeKey]) // re-raise only when the problem itself changes
  useEffect(() => () => dismissNotice('sync-problem'), [])

  return (
    <>
      <PopoverTrigger>
        <AriaButton className={cx(styles.chip, styles[status.kind])} aria-label={`Sync: ${status.label}`}>
          <i />
          {status.label}
        </AriaButton>
        <Popover aria-label="Sync status" placement="bottom end">
          {(close) => (
            <div className={styles.body}>
              <b className={styles.title}>{status.title}</b>
              <p className={styles.text}>{status.text}</p>
              {server?.url && <p className={styles.server}><Icon name="cloud" size={15} />{server.url.replace(/^https?:\/\//, '')}{server.user?.userName ? ` · ${server.user.displayName || server.user.userName}` : ''}</p>}
              {status.actions.length > 0 && (
                <div className={styles.actions}>
                  {status.actions.map((a, i) => (
                    <Button key={a.id} variant={i === 0 ? 'accent' : 'ghost'} size="sm" isPending={busy === a.id} isDisabled={busy !== null && busy !== a.id}
                      onPress={() => void run(a.id).then(() => ['server', 'encryption', 'enter-key', 'revert'].includes(a.id) && close())}>
                      {a.label}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}
        </Popover>
      </PopoverTrigger>
      <EnterKeyDialog isOpen={askKey} onClose={() => setAskKey(false)} onUnlocked={() => void syncNow()} />
    </>
  )
}
