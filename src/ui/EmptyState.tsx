import type { ReactNode } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import styles from './EmptyState.module.css'

type Props = { icon?: IconName; title: string; /** One or two sentences that say what will appear here and how to start. */ children?: ReactNode; /** Usually one Button. */ action?: ReactNode }

/** What a pane shows when it has nothing to list. Teach the next step; do not just say "nothing here". */
export function EmptyState({ icon, title, children, action }: Props) {
  return (
    <div className={styles.empty}>
      {icon && <span className={styles.tile}><Icon name={icon} size={24} /></span>}
      <b className={styles.title}>{title}</b>
      {children && <p className={styles.text}>{children}</p>}
      {action && <div className={styles.action}>{action}</div>}
    </div>
  )
}
