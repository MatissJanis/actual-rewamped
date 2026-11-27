import type { ReactNode } from 'react'
import { AnimatedNumber, Card, CardRow } from '../../ui'
import styles from './StatCard.module.css'

const whole = (n: number) => String(n)

type Props = { palette: number; label: string; value: number; hint?: ReactNode; foot?: ReactNode; /** Usually the screen's main `Button variant="onColor"`. */ action?: ReactNode }

/** The header's colour moment for the list-management screens (payees, rules, tags): one big count and the main action. */
export function StatCard({ palette, label, value, hint, foot, action }: Props) {
  return (
    <Card hero palette={palette}>
      <CardRow><span className={styles.label}>{label}</span>{hint && <span className={styles.hint}>{hint}</span>}</CardRow>
      <AnimatedNumber className={styles.value} value={value} format={whole} />
      <CardRow className={styles.footRow}><span className={styles.hint}>{foot}</span>{action}</CardRow>
    </Card>
  )
}
