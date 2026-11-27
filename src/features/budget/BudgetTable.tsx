import { startTransition, useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, DragEvent, KeyboardEvent, ReactNode } from 'react'
import { send } from '../../engine'
import { mutate } from '../../data'
import { money, monthName, monthShort, parseMoney } from '../../format'
import { AmountInput, Button, Combobox, Dialog, Icon, Link, Menu, MenuGroup, MenuItem, MenuSeparator, MenuTrigger, Meter, Pane, Skeleton, confirm, cx, groupColor, toast, usePhone } from '../../ui'
import { budgetActions, num, run, targets, transactionsHref } from './data'
import type { Category, Group, View } from './data'
import { Automations } from './Automations'
import { BalanceButton, BudgetMenu, NoteButton } from './panels'
import styles from './BudgetTable.module.css'

const pictograph = /^\p{Extended_Pictographic}/u
const segmenter = new Intl.Segmenter()
/** A category named "🛒 Groceries" brings its own glyph; the rest get their initial. */
function splitName(name: string) {
  const first = segmenter.segment(name)[Symbol.iterator]().next().value?.segment ?? ''
  return pictograph.test(first) ? { glyph: first, label: name.slice(first.length).trim() || name } : { glyph: first.toUpperCase(), label: name }
}

/** A row that can be dragged or dropped on: a category or a group. */
type Item = { kind: 'cat' | 'group'; id: string; income: boolean; /** The group a category sits in; a group's own id. */ group: string }
type Zone = { onDragOver: (e: DragEvent<HTMLElement>) => void; onDrop: (e: DragEvent<HTMLElement>) => void; 'data-drop': 'before' | 'after' | undefined }
type Dnd = {
  /** Props for the handle that starts dragging `item`. */
  handle: (item: Item) => { draggable: true; onDragStart: (e: DragEvent<HTMLElement>) => void; onDragEnd: () => void }
  /** Props for an element that `accept`s dropped categories or groups relative to `target`. */
  zone: (target: Item, accept: Item['kind']) => Zone
  /** The keyboard way to reorder: one step up or down. */
  step: (item: Item, by: -1 | 1) => void
}

/** Inline text editing for names: Enter or leaving saves, Esc cancels. `onDone(null)` means nothing changed. */
function NameInput({ initial = '', label, onDone }: { initial?: string; label: string; onDone: (name: string | null) => void }) {
  const done = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  // Opened from a menu, the menu still holds focus while it closes and would take it back: wait until it is gone.
  useEffect(() => {
    let frame = 0
    const grab = () => {
      if (document.querySelector('[role=menu]')) frame = requestAnimationFrame(grab)
      else {
        input.current?.focus()
        input.current?.select()
      }
    }
    grab()
    return () => cancelAnimationFrame(frame)
  }, [])
  const finish = (text: string | null) => {
    if (done.current) return
    done.current = true
    const name = text?.trim()
    onDone(name && name !== initial ? name : null)
  }
  return (
    <input
      ref={input}
      className={styles.nameInput}
      aria-label={label}
      placeholder={label}
      defaultValue={initial}
      autoComplete="off"
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(e.currentTarget.value)
        else if (e.key === 'Escape') finish(null)
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  )
}

/** A row that stands in for the one being deleted while the user picks where its transactions and budget go. */
function DeleteStrip({ name, options, onDelete, onCancel }: { name: string; options: ReturnType<typeof targets>; onDelete: (transferId: string) => Promise<unknown>; onCancel: () => void }) {
  const [to, setTo] = useState<string | null>(null)
  return (
    <div role="row" className={cx(styles.row, styles.cat, styles.strip)} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div role="cell" className={styles.stripIn}>
        <span>Delete <b>{name}</b> and move its transactions and budget to</span>
        <Combobox aria-label={`Move everything in ${name} to`} placeholder="Pick a category" groups={options} value={to} onChange={setTo} className={styles.stripPick} />
        <Button variant="danger" size="sm" isDisabled={!to} onPress={() => to && run(onDelete(to))}>Delete</Button>
        <Button size="sm" onPress={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

/**
 * Phones: a budgeted amount opens a sheet with room to type (arithmetic works, as in the desktop cell) and, under it,
 * the fill-in actions that sit behind the caret on desktop.
 */
function BudgetSheet({ view, month, category, value }: { view: View; month: string; category: Category; value: number }) {
  const [open, setOpen] = useState(false)
  const label = `Budgeted for ${category.name} in ${monthName(month)}`
  return (
    <>
      <button type="button" data-money="" className={cx(styles.sheetCell, value === 0 && styles.sheetZero)} aria-label={`${label}, ${money(value)}. Edit`} onClick={() => setOpen(true)}>{money(value)}</button>
      <Dialog title={category.name} isOpen={open} onOpenChange={setOpen}>
        {(close) => (
          <form
            className={styles.sheet}
            onSubmit={(e) => {
              e.preventDefault()
              const text = new FormData(e.currentTarget).get('amount') as string
              const amount = text.trim() === '' ? 0 : parseMoney(text, value)
              if (amount === null) return toast('That is not an amount', { tone: 'error' })
              if (amount !== value) run(mutate('budget/budget-amount', { month, category: category.id, amount }))
              close()
            }}
          >
            <label className={styles.sheetField}>
              <span>Budgeted in {monthName(month)}</span>
              <input name="amount" inputMode="decimal" enterKeyHint="done" autoComplete="off" autoFocus defaultValue={value ? money(value) : ''} placeholder={money(0)} onFocus={(e) => e.currentTarget.select()} />
            </label>
            <Button type="submit" variant="accent">Save</Button>
            <div className={styles.sheetActions}>
              {budgetActions({ view, month, category }).map((a) => (
                <button key={a.label} type="button" onClick={() => { a.run(); close() }}>{a.label}</button>
              ))}
            </div>
          </form>
        )}
      </Dialog>
    </>
  )
}

/** The three amounts of one row in one month. */
function Cells({ view, at, id, name, income, group, warm }: { view: View; at: number; id: string; name: string; income: boolean; /** A group total: read only. */ group?: boolean; warm?: boolean }) {
  const month = view.months[at]
  const sheet = view.sheets[at]
  const p = group ? 'group-' : ''
  const budgeted = num(sheet, `${p}budget-${id}`)
  const sum = num(sheet, `${p}sum-amount-${id}`)
  const balance = num(sheet, `${p}leftover-${id}`)
  const category = { id, name } as Category
  const block = cx(styles.m, at > 0 && styles.c) // months after the focused one are compact
  const phone = usePhone()

  if (group) {
    const received = num(sheet, 'total-income')
    return (
      <div className={block}>
        {income && !view.tracking ? <div /> : <div role="cell" data-money="" className={cx(styles.num, styles.pad)}>{money(budgeted)}</div>}
        {income && !view.tracking ? <div role="columnheader" className={styles.num}>Received</div> : income ? (
          // tracking: the sticky header says "Spent" for this column, so the income group names its own
          <div role="cell" className={cx(styles.num, styles.captioned)}><span>Received</span><span data-money="">{money(sum)}</span></div>
        ) : <div role="cell" data-money="" className={styles.num}>{money(-sum)}</div>}
        {income && view.tracking ? <div /> : <div role="cell" data-money="" className={cx(styles.num, styles.pad)}>{money(income ? received : balance)}</div>}
      </div>
    )
  }
  const spent = (
    <Link to={transactionsHref(month, id)} data-money="" className={cx(styles.spent, income && sum > 0 && styles.positive)} aria-label={`${money(income ? sum : -sum)} ${income ? 'received in' : 'spent on'} ${name} in ${monthName(month)}. Show transactions`}>
      {money(income ? sum : -sum)}
    </Link>
  )
  if (income && !view.tracking) {
    return (
      <div className={block}>
        <div />
        <div />
        <div role="cell" className={cx(styles.num, styles.pad)}>{spent}</div>
      </div>
    )
  }
  return (
    <div className={block}>
      <div role="cell" className={styles.budgetCell}>
        {at === 0 && warm && <BudgetMenu view={view} month={month} sheet={sheet} category={category} />}
        <span data-amount={month}>
          {phone ? (
            <BudgetSheet view={view} month={month} category={category} value={budgeted} />
          ) : (
            <AmountInput value={budgeted} aria-label={`Budgeted for ${name} in ${monthName(month)}`} onCommit={(amount) => mutate('budget/budget-amount', { month, category: id, amount })} />
          )}
        </span>
      </div>
      <div role="cell" className={styles.num}>{spent}</div>
      <div role="cell" className={styles.num}>
        {/* tracking income is budgeted and received only, as in Actual */}
        {!income && <BalanceButton view={view} month={month} sheet={sheet} category={category} compact={at > 0} />}
      </div>
    </div>
  )
}

type RowProps = { view: View; category: Category; group: Group; dnd: Dnd; /** The controls that only show on hover are built (see BudgetTable). */ warm: boolean }

/**
 * A full category row is some forty components, and a long budget has hundreds of rows: building them all made opening the
 * budget (and every refresh after an edit) slow. Only rows near the window are built; the rest are bare rows of the same
 * height that carry the name. A row someone is typing in, or that has a menu or popover open, is never swapped out.
 */
function LazyRow({ eager, wanted, ...props }: RowProps & { /** Built on the first render, before the observer has had its say. */ eager: boolean; /** Built now, wherever it is: it is about to be scrolled to and focused. */ wanted: boolean }) {
  const [near, setNear] = useState(eager)
  if (wanted && !near) setNear(true)
  const watch = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const observer = new IntersectionObserver(
      (entries) => {
        const { isIntersecting } = entries[entries.length - 1]
        if (isIntersecting || !(el.contains(document.activeElement) || el.querySelector('[aria-expanded="true"]'))) setNear(isIntersecting)
      },
      { rootMargin: '600px 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  if (near) return <CategoryRow {...props} rowRef={watch} />
  const { glyph, label } = splitName(props.category.name)
  return (
    <div ref={watch} role="row" data-category={props.category.id} className={cx(styles.row, styles.cat, props.category.hidden && styles.hidden)}>
      <div role="cell" className={styles.name}><span className={styles.glyph}>{glyph}</span><span className={styles.label}>{label}</span></div>
    </div>
  )
}

function CategoryRow({ view, category: c, group, dnd, warm, rowRef }: RowProps & { rowRef: (el: HTMLDivElement | null) => void | (() => void) }) {
  const [mode, setMode] = useState<'rename' | 'delete' | 'automations' | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const row = useRef<HTMLDivElement>(null)
  const setRow = useCallback((el: HTMLDivElement | null) => ((row.current = el), rowRef(el)), [rowRef]) // stable, or the observer would be rebuilt on every render
  const income = !!group.is_income
  const [month] = view.months
  const [sheet] = view.sheets
  const balance = num(sheet, `leftover-${c.id}`)
  const spent = Math.max(0, -num(sheet, `sum-amount-${c.id}`))
  const allowance = balance + spent // what this month had to work with: budgeted plus what rolled over
  const isOver = !income && balance < 0
  const single = view.months.length === 1
  const { glyph, label } = splitName(c.name)
  const item: Item = { kind: 'cat', id: c.id, income, group: group.id }
  const { 'data-drop': dropAt, ...zone } = dnd.zone(item, 'cat')
  const sources = isOver && single && !view.tracking ? targets(view, sheet, { toBudget: true, funded: true, exclude: [c.id] }).flatMap((g) => g.items) : []

  async function cover(from: { id: string; label: string }) {
    await mutate('budget/cover-overspending', { month, to: c.id, from: from.id, currencyCode: view.currency })
    toast(`Covered ${label} from ${from.label}`)
    row.current?.querySelector<HTMLElement>('[data-amount] button')?.focus({ preventScroll: true }) // the Cover button may be gone
  }
  async function remove() {
    if (await send('must-category-transfer', { id: c.id })) return setMode('delete')
    await mutate('category-delete', { id: c.id })
    toast(`Deleted ${c.name}`)
  }

  if (mode === 'delete') {
    return (
      <DeleteStrip
        name={c.name}
        options={targets(view, sheet, { income, exclude: [c.id] })}
        onCancel={() => setMode(null)}
        onDelete={(transferId) => mutate('category-delete', { id: c.id, transferId }).then(() => toast(`Deleted ${c.name}`))}
      />
    )
  }
  return (
    <div ref={setRow} role="row" {...zone} data-drop={dropAt} data-category={c.id} className={cx(styles.row, styles.cat, isOver && styles.over, c.hidden && styles.hidden)}>
      <div role="cell" className={styles.name}>
        <span className={styles.glyph} title="Drag to reorder" {...dnd.handle(item)}>{glyph}</span>
        {mode === 'rename' ? (
          <NameInput
            initial={c.name}
            label={`Rename ${c.name}`}
            onDone={(name) => {
              setMode(null)
              if (name) run(mutate('category-update', { ...c, name }))
            }}
          />
        ) : (
          <span className={styles.label} onDoubleClick={() => setMode('rename')}>{label}</span>
        )}
        {c.hidden && <span className={styles.tag}>Hidden</span>}
        {isOver && mode === null && (
          <>
            <span className={styles.flag}><Icon name="warn" size={16} /><span>Overspent</span></span>
            {sources.length > 0 && (
              <MenuTrigger>
                <Button variant="danger" size="sm"><span>Cover <span data-money="">{money(-balance)}</span></span></Button>
                <Menu>
                  <MenuGroup title="Cover it from">
                    {sources.map((s) => (
                      <MenuItem key={s.id} hint={s.hint} onAction={() => run(cover(s))}>{s.label}</MenuItem>
                    ))}
                  </MenuGroup>
                </Menu>
              </MenuTrigger>
            )}
          </>
        )}
        {mode === 'automations' && <Automations view={view} category={c} onClose={() => setMode(null)} />}
        <span className={styles.tools}>
          {(warm || noteOpen || view.notes.get(c.id)) && <NoteButton id={c.id} name={c.name} note={view.notes.get(c.id)} className={view.notes.get(c.id) ? styles.keep : undefined} isOpen={noteOpen} onOpenChange={setNoteOpen} />}
          {warm && (
          <MenuTrigger>
            <Button variant="quiet" size="sm" iconOnly aria-label={`Actions for ${c.name}`}><Icon name="more" size={16} /></Button>
            <Menu>
              <MenuItem icon="edit" onAction={() => setMode('rename')}>Rename</MenuItem>
              <MenuItem icon="note" onAction={() => setNoteOpen(true)}>{view.notes.get(c.id) ? 'Note' : 'Add a note'}</MenuItem>
              <MenuItem icon="eye" onAction={() => run(mutate('category-update', { ...c, hidden: !c.hidden }))}>{c.hidden ? 'Show' : 'Hide'}</MenuItem>
              {view.automations && !income && <MenuItem icon="sparkle" onAction={() => setMode('automations')}>Budget automations</MenuItem>}
              <MenuItem icon="up" onAction={() => dnd.step(item, -1)}>Move up</MenuItem>
              <MenuItem icon="down" onAction={() => dnd.step(item, 1)}>Move down</MenuItem>
              <MenuSeparator />
              <MenuItem icon="trash" danger onAction={() => run(remove())}>Delete</MenuItem>
            </Menu>
          </MenuTrigger>
          )}
        </span>
      </div>
      {single && (income && !view.tracking ? <div /> : <Meter value={allowance > 0 ? spent / allowance : spent > 0 ? 1 : 0} over={isOver} marker={spent > 0 ? Math.max(0, allowance) / spent : 1} />)}
      {view.months.map((m, i) => <Cells key={m} view={view} at={i} id={c.id} name={c.name} income={income} warm={warm} />)}
    </div>
  )
}

type GroupProps = { view: View; group: Group; color: string; dnd: Dnd; collapsed: boolean; onToggle: () => void; eager: ReadonlySet<string>; focusId?: string | null; warm: boolean }

function GroupRows({ view, group: g, color, dnd, collapsed, onToggle, eager, focusId, warm }: GroupProps) {
  const [mode, setMode] = useState<'rename' | 'delete' | 'add' | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const income = !!g.is_income
  const all = g.categories ?? []
  const categories = all.filter((c) => view.showHidden || !c.hidden)
  const item: Item = { kind: 'group', id: g.id, income, group: g.id }
  const { 'data-drop': dropGroup, ...groupZone } = dnd.zone(item, 'group')
  const { 'data-drop': dropCat, ...catZone } = dnd.zone(item, 'cat')
  const { categories: _, ...entity } = g // the engine wants the bare group

  async function remove() {
    const needs = await Promise.all(all.map((c) => send('must-category-transfer', { id: c.id })))
    if (needs.some(Boolean)) return setMode('delete')
    if (all.length && !(await confirm({ title: `Delete ${g.name}?`, body: `Its ${all.length} ${all.length === 1 ? 'category goes' : 'categories go'} with it.`, confirmLabel: 'Delete group', danger: true }))) return
    await mutate('category-group-delete', { id: g.id })
    toast(`Deleted ${g.name}`)
  }

  return (
    <div role="rowgroup" {...groupZone} data-drop={dropGroup} className={cx(styles.group, g.hidden && styles.hidden)} style={{ '--g': color } as CSSProperties}>
      {mode === 'delete' ? (
        <DeleteStrip
          name={g.name}
          options={targets(view, view.sheets[0], { exclude: all.map((c) => c.id) })}
          onCancel={() => setMode(null)}
          onDelete={(transferId) => mutate('category-group-delete', { id: g.id, transferId }).then(() => toast(`Deleted ${g.name}`))}
        />
      ) : (
        <div role="row" {...catZone} data-drop={dropCat} className={cx(styles.row, styles.groupRow)}>
          <div role="cell" className={styles.groupHead}>
            <Button variant="quiet" size="sm" iconOnly aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${g.name}`} aria-expanded={!collapsed} onPress={onToggle} className={cx(styles.chevron, collapsed && styles.closed)}>
              <Icon name="down" size={16} />
            </Button>
            {mode === 'rename' ? (
              <NameInput
                initial={g.name}
                label={`Rename ${g.name}`}
                onDone={(name) => {
                  setMode(null)
                  if (name) run(mutate('category-group-update', { ...entity, name }))
                }}
              />
            ) : (
              <span className={styles.groupName} onDoubleClick={() => setMode('rename')} {...(income ? null : { ...dnd.handle(item), title: 'Drag to reorder' })}>{g.name}</span>
            )}
            {g.hidden && <span className={styles.tag}>Hidden</span>}
            <span className={styles.tools}>
              {warm && <Button variant="quiet" size="sm" iconOnly aria-label={`Add a category to ${g.name}`} onPress={() => { if (collapsed) onToggle(); setMode('add') }}><Icon name="plus" size={16} /></Button>}
              {(warm || noteOpen || view.notes.get(g.id)) && <NoteButton id={g.id} name={g.name} note={view.notes.get(g.id)} className={view.notes.get(g.id) ? styles.keep : undefined} isOpen={noteOpen} onOpenChange={setNoteOpen} />}
              {warm && (
              <MenuTrigger>
                <Button variant="quiet" size="sm" iconOnly aria-label={`Actions for ${g.name}`}><Icon name="more" size={16} /></Button>
                <Menu>
                  <MenuItem icon="plus" onAction={() => { if (collapsed) onToggle(); setMode('add') }}>Add category</MenuItem>
                  <MenuItem icon="edit" onAction={() => setMode('rename')}>Rename</MenuItem>
                  <MenuItem icon="note" onAction={() => setNoteOpen(true)}>{view.notes.get(g.id) ? 'Note' : 'Add a note'}</MenuItem>
                  {!income && <MenuItem icon="eye" onAction={() => run(mutate('category-group-update', { ...entity, hidden: !g.hidden }))}>{g.hidden ? 'Show' : 'Hide'}</MenuItem>}
                  {!income && <MenuItem icon="up" onAction={() => dnd.step(item, -1)}>Move up</MenuItem>}
                  {!income && <MenuItem icon="down" onAction={() => dnd.step(item, 1)}>Move down</MenuItem>}
                  {!income && <MenuSeparator />}
                  {!income && <MenuItem icon="trash" danger onAction={() => run(remove())}>Delete</MenuItem>}
                </Menu>
              </MenuTrigger>
              )}
            </span>
          </div>
          {view.months.length === 1 && <div />}
          {view.months.map((m, i) => <Cells key={m} view={view} at={i} id={g.id} name={g.name} income={income} group />)}
        </div>
      )}
      {!collapsed && categories.map((c) => <LazyRow key={c.id} view={view} category={c} group={g} dnd={dnd} warm={warm} eager={eager.has(c.id)} wanted={c.id === focusId} />)}
      {mode === 'add' && (
        <div role="row" className={cx(styles.row, styles.cat)}>
          <div role="cell" className={styles.name}>
            <span className={styles.glyph} aria-hidden="true"><Icon name="plus" size={16} /></span>
            <NameInput
              label={`New category in ${g.name}`}
              onDone={(name) => {
                setMode(null)
                if (name) run(mutate('category-create', { name, groupId: g.id, isIncome: income }))
              }}
            />
          </div>
        </div>
      )}
    </div>
  )
}

/** Spreadsheet keys for the budgeted cells: arrows move, Enter commits and edits the cell below, Tab the next one. */
function onCellKey(e: KeyboardEvent<HTMLElement>) {
  const target = e.target as HTMLElement
  const cell = target.closest<HTMLElement>('[data-amount]')
  if (!cell || e.altKey || e.metaKey || e.ctrlKey) return
  const editing = target.tagName === 'INPUT'
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-amount]')]
  const column = all.filter((c) => c.dataset.amount === cell.dataset.amount)
  const down = column[column.indexOf(cell) + 1]
  const up = column[column.indexOf(cell) - 1]
  let next: HTMLElement | undefined
  if (e.key === 'ArrowDown') next = down
  else if (e.key === 'ArrowUp') next = up
  else if (e.key === 'Enter' && editing) next = e.shiftKey ? up : down
  else if (e.key === 'Tab' && editing) next = all[all.indexOf(cell) + (e.shiftKey ? -1 : 1)]
  else if (!editing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) next = all[all.indexOf(cell) + (e.key === 'ArrowLeft' ? -1 : 1)]
  else return
  if (!next) return // at an edge: leave the key to the cell itself
  e.preventDefault()
  e.stopPropagation()
  const button = next.querySelector('button')
  button?.focus() // leaving an edited cell commits it
  if (editing && (e.key === 'Enter' || e.key === 'Tab')) button?.click()
}

type Props = { view: View; collapsed: string[]; setCollapsed: (ids: string[]) => void; /** Make another month the focused one. */ goMonth: (month: string) => void; /** A category whose row must be complete now (it is about to be scrolled to and focused). */ focusId?: string | null }

/** The category table: one block of budgeted / spent / balance per month shown. */
export function BudgetTable({ view, collapsed, setCollapsed, goMonth, focusId }: Props) {
  const [addingGroup, setAddingGroup] = useState(false)
  // The row tools and the fill-in caret only show on hover, and they are most of what a row costs to build. The first render
  // leaves them out so the numbers are on screen sooner; they follow as soon as the browser is idle (rows with a note keep theirs).
  const [warm, setWarm] = useState(false)
  useEffect(() => {
    const go = () => startTransition(() => setWarm(true))
    if (!('requestIdleCallback' in window)) return void setTimeout(go, 200) // Safari
    const id = requestIdleCallback(go, { timeout: 500 })
    return () => cancelIdleCallback(id)
  }, [])
  // Phones show two amounts a row: the balance, and budgeted or spent. A tap on the column header swaps them.
  const phone = usePhone()
  const [alt, setAlt] = useState(false)
  const swap = (label: string) => (phone ? <button type="button" className={styles.swap} aria-label={`${label}. Show ${alt ? 'budgeted' : 'spent'} instead`} onClick={() => setAlt(!alt)}>{label}<Icon name="transfer" size={12} /></button> : label)
  const [over, setOver] = useState<{ id: string; accept: Item['kind']; after: boolean } | null>(null)
  const drag = useRef<Item | null>(null)
  const multi = view.months.length > 1
  const shown = (g: Group) => view.showHidden || !g.hidden
  const expense = view.groups.filter((g) => !g.is_income)
  const income = view.groups.filter((g) => g.is_income)
  const siblings = (item: Item) => (item.kind === 'group' ? expense : (view.groups.find((g) => g.id === item.group)?.categories ?? []))

  function place(d: Item, t: Item, after: boolean) {
    const list = siblings(d.kind === 'group' ? d : { ...t, kind: 'cat' })
    const i = list.findIndex((x) => x.id === t.id)
    // the engine inserts before `targetId`; null means at the end
    const targetId = d.kind === 'cat' && t.kind === 'group' ? (list[0]?.id ?? null) : after ? (list[i + 1]?.id ?? null) : t.id
    if (targetId === d.id) return
    run(d.kind === 'group' ? mutate('category-group-move', { id: d.id, targetId }) : mutate('category-move', { id: d.id, groupId: t.group, targetId }))
  }

  const dnd: Dnd = {
    handle: (item) => ({
      draggable: true,
      onDragStart: (e) => {
        drag.current = item
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', item.id)
        const row = e.currentTarget.closest('[role=row]')
        if (row) e.dataTransfer.setDragImage(row, 24, 24)
      },
      onDragEnd: () => {
        drag.current = null
        setOver(null)
      },
    }),
    zone: (t, accept) => ({
      onDragOver: (e) => {
        const d = drag.current
        if (!d || d.kind !== accept || d.id === t.id || (accept === 'cat' && d.income !== t.income)) return
        e.preventDefault()
        e.stopPropagation()
        const r = e.currentTarget.getBoundingClientRect()
        // a category on a group header lands at the top of that group; nothing goes below Income
        const after = t.kind !== accept ? true : accept === 'group' && t.income ? false : e.clientY > r.top + r.height / 2
        setOver((o) => (o && o.id === t.id && o.accept === accept && o.after === after ? o : { id: t.id, accept, after }))
      },
      onDrop: (e) => {
        const d = drag.current
        if (!d || !over || over.id !== t.id || over.accept !== accept) return
        e.preventDefault()
        e.stopPropagation()
        drag.current = null
        setOver(null)
        place(d, t, over.after)
      },
      'data-drop': over?.id === t.id && over.accept === accept ? (over.after ? 'after' : 'before') : undefined,
    }),
    step: (item, by) => {
      const list = siblings(item).filter((x) => view.showHidden || !x.hidden || x.id === item.id)
      const to = list[list.findIndex((x) => x.id === item.id) + by]
      if (to) place(item, { ...item, id: to.id }, by > 0)
    },
  }

  const toggle = (id: string) => setCollapsed(collapsed.includes(id) ? collapsed.filter((x) => x !== id) : [...collapsed, id])
  // The rows a window shows before any scrolling start complete; the observer in LazyRow takes it from there.
  const eager = new Set<string>()
  const fits = Math.ceil(window.innerHeight / 50)
  for (const g of [...expense.filter(shown), ...income]) {
    if (collapsed.includes(g.id)) continue
    for (const c of g.categories ?? []) if (eager.size < fits && (view.showHidden || !c.hidden)) eager.add(c.id)
  }
  const group = (g: Group, color: string): ReactNode => <GroupRows key={g.id} view={view} group={g} color={color} dnd={dnd} collapsed={collapsed.includes(g.id)} onToggle={() => toggle(g.id)} eager={eager} focusId={focusId} warm={warm} />
  const loading = !view.sheets[0]

  return (
    <Pane main className={cx(styles.table, multi && styles.multi)} role="table" aria-label="Budget categories" data-alt={(phone && alt) || undefined} style={{ '--n': view.months.length } as CSSProperties} onKeyDownCapture={onCellKey}>
      <div role="rowgroup" className={styles.head}>
      {multi && (
        <div role="row" className={cx(styles.row, styles.monthsRow)}>
          <div />
          {view.months.map((m, i) => (
            <div key={m} className={cx(styles.monthHead, i > 0 && styles.cHead)}>
              <button type="button" className={cx(styles.monthName, i === 0 && styles.focused)} disabled={i === 0} onClick={() => goMonth(m)} aria-label={i === 0 ? monthName(m) : `Focus on ${monthName(m)}`}>
                {monthShort(m)}
              </button>
              <span className={styles.monthSum}>
                {view.tracking ? 'Saved' : 'To Budget'} <b data-money="" className={cx(num(view.sheets[i], view.tracking ? 'real-saved' : 'to-budget') < 0 && styles.negativeText)}>{money(num(view.sheets[i], view.tracking ? 'real-saved' : 'to-budget'))}</b>
              </span>
            </div>
          ))}
        </div>
      )}
      <div role="row" className={cx(styles.row, styles.header)}>
        <div role="columnheader">Category</div>
        {!multi && <div />}
        {view.months.map((m, i) => (
          <div key={m} className={cx(styles.m, i > 0 && styles.c)}>
            <div role="columnheader" className={cx(styles.num, styles.pad)}>{swap('Budgeted')}</div>
            <div role="columnheader" className={styles.num}>{swap('Spent')}</div>
            <div role="columnheader" className={cx(styles.num, styles.pad)}>Balance</div>
          </div>
        ))}
      </div>
      </div>
      {loading && <div className={styles.loading}>{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} height={34} />)}</div>}
      {!loading && expense.filter(shown).map((g) => group(g, groupColor(expense.indexOf(g))))}
      {!loading && (
        <div className={styles.addGroup}>
          {addingGroup ? (
            <NameInput
              label="New group name"
              onDone={(name) => {
                setAddingGroup(false)
                if (name) run(mutate('category-group-create', { name }))
              }}
            />
          ) : (
            <Button variant="quiet" size="sm" onPress={() => setAddingGroup(true)}><Icon name="plus" size={16} />Add group</Button>
          )}
        </div>
      )}
      {!loading && income.map((g) => group(g, 'var(--group-income)'))}
    </Pane>
  )
}
