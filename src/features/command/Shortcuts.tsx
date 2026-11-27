import { useState } from 'react'
import { Dialog, SearchField } from '../../ui'
import { Keys } from './Keys'
import { registeredCommands, setOpen, useOpen } from './registry'
import type { Command } from './registry'
import styles from './Shortcuts.module.css'

type Row = { text: string; keys: string[] }
type Section = { title: string; accent?: string; rows: Row[] }

// The shortcuts other screens and the shared fields implement themselves. Keep in step with their key handlers:
// budget/BudgetTable (onCellKey), accounts/TransactionTable (api.key) and cells (CellEditor), reports/Dashboard (onNudge),
// reports/charts/XYChart, ui/DateInput, ui/AmountInput, the note editors.
const elsewhere: Section[] = [
  {
    title: 'Budget table', accent: 'var(--accent-budget)',
    rows: [
      { text: 'Move between amounts', keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
      { text: 'Edit the amount', keys: ['Enter'] },
      { text: 'Save and move down, or up', keys: ['Enter', 'shift+Enter'] },
      { text: 'Save and move to the next or previous amount', keys: ['Tab', 'shift+Tab'] },
      { text: 'Cancel the edit', keys: ['Escape'] },
    ],
  },
  {
    title: 'Transactions', accent: 'var(--accent-accounts)',
    rows: [
      { text: 'Move between cells', keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
      { text: 'Edit the cell (or just start typing)', keys: ['Enter', 'F2', 'Space'] },
      { text: 'Save and move to the next or previous cell', keys: ['Tab', 'shift+Tab'] },
      { text: 'Save and move down. In the new row: add it', keys: ['Enter'] },
      { text: 'In Notes and Amount: save and move a row', keys: ['ArrowUp', 'ArrowDown'] },
      { text: 'Cancel the edit', keys: ['Escape'] },
      { text: 'Amount: money in, or money out (no sign keeps the direction)', keys: ['+', '-'] },
      { text: 'Select the row, from any of its cells', keys: ['shift+Space'] },
      { text: 'Select every transaction in the view', keys: ['mod+a'] },
    ],
  },
  {
    title: 'Selected transactions', accent: 'var(--accent-accounts)',
    rows: [
      { text: 'Set the account, payee, notes, category or amount', keys: ['a', 'p', 'n', 'c', 'm'] },
      { text: 'Mark cleared', keys: ['l'] },
      { text: 'Link to a schedule', keys: ['s'] },
      { text: 'Delete', keys: ['d'] },
      { text: 'Clear the selection', keys: ['Escape'] },
    ],
  },
  {
    title: 'Reports', accent: 'var(--accent-reports)',
    rows: [
      { text: 'Move or resize a card, from its handle', keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
      { text: 'Step through a chart', keys: ['ArrowLeft', 'ArrowRight'] },
      { text: 'First or last point of a chart', keys: ['Home', 'End'] },
      { text: 'Open the transactions behind a point', keys: ['Enter'] },
    ],
  },
  {
    title: 'Fields',
    rows: [
      { text: 'Amounts do the maths: 12.50+3, or +50 to add to what is there', keys: ['+', '-', '*', '/'] },
      { text: 'Date field: one day later or earlier', keys: ['ArrowUp', 'ArrowDown'] },
      { text: 'Save a note', keys: ['mod+Enter'] },
      { text: 'Save a field, or put it back', keys: ['Enter', 'Escape'] },
    ],
  },
  {
    title: 'Command bar',
    rows: [
      { text: 'Move through results', keys: ['ArrowUp', 'ArrowDown'] },
      { text: 'Run the result', keys: ['Enter'] },
      { text: 'Its second action (shown in the footer)', keys: ['mod+Enter'] },
      { text: 'Back a step, or close', keys: ['Escape'] },
    ],
  },
]

function Sheet({ global }: { global: Command[] }) {
  const [filter, setFilter] = useState('')
  const [registered] = useState(registeredCommands)
  const withKeys = (list: Command[]) => list.filter((c) => c.shortcut).map((c) => ({ text: c.title.replace(/ \(.*\)$/, ''), keys: [c.shortcut!] }))
  const nav = global.filter((c) => c.id.startsWith('nav:'))
  const sections: Section[] = [
    { title: 'Everywhere', rows: [{ text: 'Open the command bar', keys: ['mod+k'] }, ...withKeys(global.filter((c) => !c.id.startsWith('nav:') && !c.id.startsWith('month:') && c.id !== 'add-transaction'))] },
    { title: 'On this screen', rows: withKeys(registered) },
    { title: 'Go to', rows: withKeys(nav) },
    { title: 'Budget', accent: 'var(--accent-budget)', rows: [{ text: 'This month', keys: ['0'] }, { text: 'Previous or next month', keys: ['ArrowLeft', 'ArrowRight'] }] },
    { title: 'Accounts', accent: 'var(--accent-accounts)', rows: [{ text: 'Add a transaction', keys: ['t'] }] },
    ...elsewhere,
  ]
  const needle = filter.trim().toLowerCase()
  const shown = sections.map((s) => ({ ...s, rows: s.rows.filter((r) => !needle || `${s.title} ${r.text} ${r.keys.join(' ')}`.toLowerCase().includes(needle)) })).filter((s) => s.rows.length)

  return (
    <>
      <SearchField aria-label="Search shortcuts" placeholder="Search shortcuts" value={filter} onChange={setFilter} autoFocus />
      <div className={styles.columns}>
        {shown.map((s) => (
          <section key={s.title} className={styles.section} style={{ color: s.accent }}>
            <h3 className={styles.heading}>{s.title}</h3>
            <dl className={styles.rows}>
              {s.rows.map((r) => (
                <div key={r.text} className={styles.row}>
                  <dt>{r.text}</dt>
                  <dd>{r.keys.map((k) => <Keys key={k} of={k} />)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {!shown.length && <p className={styles.none}>No shortcut matches “{filter.trim()}”.</p>}
      </div>
      <p className={styles.note}>Shortcuts wait while you are typing in a field. Browser shortcuts are left alone.</p>
    </>
  )
}

/** Every keyboard shortcut in the app, on one sheet. Opened with "?", from the command bar and from the Actual menu. */
export function Shortcuts({ global }: { global: Command[] }) {
  return (
    <Dialog title="Keyboard shortcuts" width={860} isOpen={useOpen() === 'help'} onOpenChange={(open) => !open && setOpen(null)}>
      <Sheet global={global} />
    </Dialog>
  )
}
