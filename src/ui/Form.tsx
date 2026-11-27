import type { ReactNode } from 'react'
import styles from './Form.module.css'

/** A titled block of `FormRow`s inside a Pane (use `<Pane padded>`). */
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h2 className={styles.title}>{title}</h2>
      {children}
    </section>
  )
}

type RowProps = { label: string; description?: ReactNode; /** The control: a Switch, Select, Button, text... Sits on the right. */ children?: ReactNode }

/**
 * One setting: label and description on the left, control on the right, hairline between rows.
 * The row is a <label>, so a single control inside is named by it. For a Switch, pass it without children.
 */
export function FormRow({ label, description, children }: RowProps) {
  return (
    <label className={styles.row}>
      <span className={styles.text}>
        <b>{label}</b>
        {description && <span>{description}</span>}
      </span>
      {children}
    </label>
  )
}
