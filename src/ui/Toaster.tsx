import { useSyncExternalStore } from 'react'
import { Icon } from './Icon'
import styles from './Toaster.module.css'
import { cx } from './cx'
import { toastStore } from './toast'

/** Renders what `toast()` queues. Mounted once, by the app root. */
export function Toaster() {
  const items = useSyncExternalStore(toastStore.subscribe, toastStore.get)
  return (
    <div className={styles.region} role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={cx(styles.toast, t.tone === 'error' && styles.error)}>
          {t.tone === 'error' && <span className={styles.badge}><Icon name="warn" size={16} /></span>}
          {t.message}
        </div>
      ))}
    </div>
  )
}
