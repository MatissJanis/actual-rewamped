import { useState, useSyncExternalStore } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'
import styles from './Notifications.module.css'
import { cx } from './cx'
import { dismissNotice, noticeStore } from './notify'
import type { Notice } from './notify'
import { toast } from './toast'

function Item({ notice }: { notice: Notice }) {
  const [busy, setBusy] = useState<'action' | 'secondary' | null>(null)
  function run(which: 'action' | 'secondary') {
    setBusy(which)
    Promise.resolve(notice[which]!.run())
      .then(() => dismissNotice(notice.id))
      .catch((e: unknown) => toast((e as { message?: string } | null)?.message || 'That did not work', { tone: 'error' }))
      .finally(() => setBusy(null))
  }
  return (
    <li className={cx(styles.notice, styles[notice.tone])}>
      <span className={styles.badge}><Icon name={notice.tone === 'info' ? 'sparkle' : 'warn'} size={16} /></span>
      <div className={styles.text}>
        <b>{notice.title}</b>
        {notice.message && <p>{notice.message}</p>}
        {(notice.action || notice.secondary) && (
          <div className={styles.actions}>
            {notice.action && <Button size="sm" variant="accent" isPending={busy === 'action'} isDisabled={busy === 'secondary'} onPress={() => run('action')}>{notice.action.label}</Button>}
            {notice.secondary && <Button size="sm" isPending={busy === 'secondary'} isDisabled={busy === 'action'} onPress={() => run('secondary')}>{notice.secondary.label}</Button>}
          </div>
        )}
      </div>
      <Button variant="quiet" size="sm" iconOnly aria-label={`Dismiss: ${notice.title}`} onPress={() => dismissNotice(notice.id)}><Icon name="close" size={16} /></Button>
    </li>
  )
}

/** Renders what `notify()` raises: a stack in the top right that stays until dismissed. Mounted once, by the app root. */
export function Notifications() {
  const items = useSyncExternalStore(noticeStore.subscribe, noticeStore.get)
  return (
    <ul className={styles.region} aria-label="Notifications" aria-live="polite">
      {items.map((n) => <Item key={n.id} notice={n} />)}
    </ul>
  )
}
