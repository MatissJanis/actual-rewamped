import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, ComboBox, Input, Label, ListBox, ListBoxItem, Popover } from 'react-aria-components'
import { Icon } from './Icon'
import styles from './Combobox.module.css'
import menu from './Menu.module.css'
import popover from './Popover.module.css'
import { cx } from './cx'

export type ComboItem = { id: string; label: string; /** Right-aligned detail, e.g. a balance. */ hint?: ReactNode; /** Shown muted (hidden category, closed account). */ dim?: boolean }
export type ComboGroup = { title: string; items: ComboItem[] }

type Props = {
  /** A flat list, or use `groups`. */
  items?: ComboItem[]
  groups?: ComboGroup[]
  /** Selected id, or null. */
  value: string | null
  onChange: (id: string | null) => void
  /** Adds a `Create "typed text"` row. Return the new item's id to select it (a promise is fine). */
  onCreate?: (text: string) => string | void | Promise<string | void>
  /** Emptying the text clears the value, and an x button appears. Otherwise the text snaps back. */
  clearable?: boolean
  /** Visible label. Without one, pass `aria-label`. */
  label?: string
  'aria-label'?: string
  placeholder?: string
  /** `cell`: no chrome until hovered or focused, for dense tables. `field` (default): a form control. */
  variant?: 'field' | 'cell'
  isDisabled?: boolean
  autoFocus?: boolean
  className?: string
}

const CREATE = '\u0000create'
// ponytail: a group shows its first CAP matches and says how many more there are, instead of virtualising the list.
// Nobody scrolls through thousands of payees, and building a row for each made the list take a second to open.
const CAP = 50
const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** A searchable picker. Focus shows everything; typing filters (accents and case ignored); Enter picks; Esc closes. */
export function Combobox({ items, groups, value, onChange, onCreate, clearable, label, placeholder, variant = 'field', className, ...rest }: Props) {
  const all = groups ?? [{ title: '', items: items ?? [] }]
  const selected = all.flatMap((g) => g.items).find((i) => i.id === value)
  const label_ = selected?.label ?? ''
  const [text, setText] = useState(label_)
  const [filtering, setFiltering] = useState(false)
  const inside = useRef(false) // the input refocuses itself when the list opens; only the first focus counts as arriving

  // Follow the value when it changes from outside (or its label loads).
  const [seen, setSeen] = useState(label_)
  if (seen !== label_) {
    setSeen(label_)
    setText(label_)
  }

  const needle = filtering ? norm(text.trim()) : ''
  const typed = text.trim()
  const canCreate = !!onCreate && filtering && typed !== '' && !all.some((g) => g.items.some((i) => norm(i.label) === norm(typed)))
  type Row = ComboItem | { id: string; title: string }
  const rows: Row[] = all.flatMap((g): Row[] => {
    const hits = needle ? g.items.filter((i) => norm(i.label).includes(needle)) : g.items
    const shown = hits.length > CAP ? hits.slice(0, CAP) : hits
    if (selected && !shown.includes(selected) && hits.includes(selected)) shown.push(selected) // the current value is always in the list
    const more: Row[] = hits.length > shown.length ? [{ id: `more:${g.title}`, title: `${(hits.length - shown.length).toLocaleString()} more. Type to narrow them down` }] : []
    return !hits.length ? [] : g.title ? [{ id: `heading:${g.title}`, title: g.title }, ...shown, ...more] : [...shown, ...more]
  })
  if (canCreate) rows.push({ id: CREATE, label: typed })

  // react-aria also reports `null` whenever the text stops matching the selection; that is typing, not clearing, so it is ignored.
  async function select(key: string | null) {
    if (key === null) return
    setFiltering(false)
    // The text must change in the same render as the value, or react-aria reads it as typing and reopens the list.
    if (key !== CREATE) {
      setText(all.flatMap((g) => g.items).find((i) => i.id === key)?.label ?? '')
      return onChange(key)
    }
    const id = await onCreate!(typed)
    if (id) onChange(id)
  }

  return (
    <ComboBox
      {...rest}
      className={cx(styles.combo, styles[variant], className)}
      menuTrigger="focus"
      allowsEmptyCollection
      selectedKey={value}
      onSelectionChange={(k) => void select(k as string | null)}
      inputValue={text}
      onInputChange={(t) => {
        setText(t)
        setFiltering(true)
        if (t === '' && clearable && value !== null) onChange(null)
      }}
      onBlur={() => {
        inside.current = false
        setText(selected?.label ?? '')
      }}
      onOpenChange={(open) => !open && setFiltering(false)}
    >
      {label && <Label className={styles.label}>{label}</Label>}
      <div className={styles.control}>
        <Input
          className={styles.input}
          placeholder={placeholder}
          onKeyDownCapture={(e) => {
            // Enter after typing, with no row arrowed to, picks the first match (table cells do the same on Tab and Enter).
            if (e.key !== 'Enter' || !filtering || e.currentTarget.getAttribute('aria-activedescendant')) return
            const first = rows.find((r) => !('title' in r))
            if (!first) return
            e.preventDefault()
            e.stopPropagation()
            void select(first.id)
          }}
          onFocus={(e) => {
            if (inside.current) return
            inside.current = true
            setFiltering(false)
            e.currentTarget.select()
          }}
        />
        {clearable && value !== null && (
          // Not a react-aria Button: inside a ComboBox those become the menu toggle.
          <button type="button" className={styles.clear} aria-label="Clear" tabIndex={-1} onClick={() => onChange(null)}><Icon name="close" size={14} /></button>
        )}
        <Button className={styles.toggle}><Icon name="down" size={14} /></Button>
      </div>
      <Popover offset={6} className={cx(popover.popover, styles.popover)}>
        {/* ponytail: group titles are disabled rows, not ListBoxSections. Re-rendering sections while the list is open crashes
            React 19 dev builds (its render profiler walks react-aria's collection nodes, whose childNodes getter throws).
            Switch back to ListBoxSection + Header once react-aria-components fixes that. */}
        <ListBox
          // ponytail: react-aria brings the selected option into view when the list opens and, if the list had to scroll for it,
          // also centres the whole list in the window (`scrollIntoView` on this element). That scrolls the page, and a page
          // scroll closes the popover: in a scrolled table the picker shut the moment it opened. The list sits by its field already.
          ref={(el: HTMLDivElement | null) => void (el && (el.scrollIntoView = () => {}))}
          items={rows}
          className={cx(menu.menu, styles.list)}
          renderEmptyState={() => <div className={styles.none}>Nothing matches</div>}>
          {(row) =>
            'title' in row ? (
              <ListBoxItem id={row.id} textValue={row.title} isDisabled className={cx(menu.header, styles.heading)}>{row.title}</ListBoxItem>
            ) : row.id === CREATE ? (
              <ListBoxItem id={CREATE} textValue={row.label} className={cx(menu.item, styles.create)}>
                <Icon name="plus" size={16} />
                <span className={menu.label}>Create “{row.label}”</span>
              </ListBoxItem>
            ) : (
              option(row)
            )
          }
        </ListBox>
      </Popover>
    </ComboBox>
  )
}

function option(i: ComboItem) {
  return (
    <ListBoxItem id={i.id} textValue={i.label} className={cx(menu.item, styles.option, i.dim && styles.dim)}>
      <span className={menu.label}>{i.label}</span>
      {i.hint != null && <span className={menu.hint}>{i.hint}</span>}
    </ListBoxItem>
  )
}
