import type { CSSProperties, HTMLAttributes, ReactNode } from 'react'
import { Icon } from './Icon'
import styles from './Table.module.css'
import { cx } from './cx'

type TableProps = HTMLAttributes<HTMLDivElement> & {
  /** CSS grid columns shared by the header and every row, e.g. `'minmax(160px, 2fr) 1fr 120px'`. */
  columns: string
  'aria-label': string
}

/**
 * Dense data table pieces in the Budget table's look. Put it inside a `Pane`. They are plain grid rows
 * (`role="table"` / `row` / `cell`), so you can wrap the rows in your own virtualiser.
 */
export function Table({ columns, className, style, ...rest }: TableProps) {
  return <div role="table" {...rest} className={cx(styles.table, className)} style={{ '--cols': columns, ...style } as CSSProperties} />
}

/** The header row. Sticks to the top of the nearest scroller (set `--table-sticky-top` on the Table to offset it). */
export function TableHeader({ children }: { children: ReactNode }) {
  return <div role="row" className={cx(styles.row, styles.header)}>{children}</div>
}

type ColumnProps = {
  children?: ReactNode
  /** Right-align, for numbers. */
  numeric?: boolean
  /** Current sort on this column, if any. */
  sort?: 'asc' | 'desc' | null
  /** Makes the header a button. Called when pressed; you decide the next direction. */
  onSort?: () => void
}

export function ColumnHeader({ children, numeric, sort, onSort }: ColumnProps) {
  const content = onSort ? (
    <button type="button" className={styles.sort} onClick={onSort}>
      {children}
      <Icon name={sort === 'asc' ? 'up' : 'down'} size={12} className={cx(styles.arrow, sort && styles.sorted)} />
    </button>
  ) : children
  return <div role="columnheader" aria-sort={sort ? (sort === 'asc' ? 'ascending' : 'descending') : undefined} className={cx(styles.cell, numeric && styles.numeric)}>{content}</div>
}

type RowProps = HTMLAttributes<HTMLDivElement> & { selected?: boolean; /** Taller row with a heavy title, to start a group. */ group?: boolean }

/** A row. Hover tint; `selected` tints it with the accent. Pass `onClick` to make the whole row clickable. */
export function TableRow({ selected, group, className, ...rest }: RowProps) {
  return <div role="row" aria-selected={selected || undefined} {...rest} className={cx(styles.row, group ? styles.group : styles.body, rest.onClick && styles.clickable, className)} />
}

type CellProps = HTMLAttributes<HTMLDivElement> & { /** Right-aligned tabular figures. */ numeric?: boolean; /** Secondary text colour. */ muted?: boolean; /** The row's main text: heavier. */ strong?: boolean }

/** A cell. Text is clipped with an ellipsis. */
export function TableCell({ numeric, muted, strong, className, ...rest }: CellProps) {
  return <div role="cell" {...rest} className={cx(styles.cell, numeric && styles.numeric, muted && styles.muted, strong && styles.strong, className)} />
}
