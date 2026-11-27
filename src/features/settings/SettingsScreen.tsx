import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { useBudgetFile, usePrefs, useServer, useSyncState } from '../../data'
import { Card, CardRow, Icon, PageHeader, Pane } from '../../ui'
import { describeSync } from '../files/syncStatus'
import { General } from './General'
import { DataAndAdvanced, Experimental, SyncAndSecurity } from './Sections'
import styles from './Settings.module.css'
import { Users } from './Users'

/** Everything about this budget file and this browser: formats, look, sync and security, data tools, experiments. */
export function SettingsScreen() {
  const { data: file } = useBudgetFile()
  const { data: prefs } = usePrefs()
  const { data: server } = useServer()
  const sync = describeSync(file, server, useSyncState())
  const { hash } = useLocation()
  const multiuser = server?.status === 'signed-in' && server.multiuser

  // /settings#sync and #data jump to their pane (the sync chip and notices link here)
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [hash])

  return (
    <>
      <PageHeader
        kicker="This budget"
        title="Settings"
        hero={
          <Card hero palette={8} aria-hidden>
            <CardRow><span className={styles.cardLabel}>{prefs?.budgetType === 'tracking' ? 'Tracking budget' : 'Envelope budget'}</span></CardRow>
            <div className={styles.cardBig}>{file?.budgetName}</div>
            <CardRow className={styles.cardFoot}><span>{sync.label}</span><Icon name={file?.encryptKeyId ? 'lock' : sync.kind === 'local' ? 'files' : 'cloud'} size={22} /></CardRow>
          </Card>
        }
      >
        Formats, the look of the app, where your data lives and who can read it.
      </PageHeader>
      <Pane main padded><General /></Pane>
      <Pane padded id="sync" className={styles.anchor}><SyncAndSecurity /></Pane>
      {multiuser && <Pane padded><Users /></Pane>}
      <Pane padded id="data" className={styles.anchor}><DataAndAdvanced /></Pane>
      <Pane padded><Experimental /></Pane>
    </>
  )
}
