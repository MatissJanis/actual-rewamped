import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { Dialog, Modal, ModalOverlay } from 'react-aria-components'
import { Icon } from '../../ui'
import styles from './CommandBar.module.css'
import { useEntityCommands } from './commands'
import { score } from './fuzzy'
import { Keys } from './Keys'
import { mac, recentIds, registeredCommands, runCommand, setOpen, useOpen } from './registry'
import type { Command, Page } from './registry'

type Group = { title: string; items: Command[] }
const CAP = 7 // results per group; a lone group may show more
const HERE = 'On this screen'

/** Rank `commands` against `query` and group them, best group first. Scans a few thousand rows in about a millisecond. */
function search(index: { cmd: Command; text: string; extra: string }[], query: string, keepOrder = false): Group[] {
  const needle = query.trim().toLowerCase()
  const groups = new Map<string, { cmd: Command; s: number }[]>()
  for (const x of index) {
    const s = needle ? score(needle, x.text) || (x.extra ? score(needle, x.extra, false) * 0.6 : 0) : x.cmd.hidden ? 0 : 1
    if (!s) continue
    const title = x.cmd.group ?? HERE
    const list = groups.get(title)
    if (list) list.push({ cmd: x.cmd, s })
    else groups.set(title, [{ cmd: x.cmd, s }])
  }
  const ranked = [...groups].map(([title, hits]) => ({ title, hits: needle ? hits.sort((a, b) => b.s - a.s) : hits }))
  if (needle && !keepOrder) ranked.sort((a, b) => b.hits[0].s - a.hits[0].s)
  const cap = keepOrder ? 60 : ranked.length === 1 ? 30 : CAP
  return ranked.map((g) => ({ title: g.title, items: g.hits.slice(0, cap).map((h) => h.cmd) }))
}

/** What the bar shows before anything is typed: recent picks, what fits this screen, then the places and the everyday actions. */
function suggestions(all: Command[], here: Command[]): Group[] {
  const byId = new Map(all.map((c) => [c.id, c]))
  const seen = new Set<string>()
  const fresh = (list: (Command | undefined)[]) => list.filter((c): c is Command => !!c && !c.hidden && !seen.has(c.id) && !!seen.add(c.id))
  return [
    { title: 'Recent', items: fresh(recentIds().map((id) => byId.get(id))).slice(0, 4) },
    { title: HERE, items: fresh(here) },
    { title: 'Go to', items: fresh(all.filter((c) => c.id.startsWith('nav:') && c.shortcut)) },
    { title: 'Actions', items: fresh(all.filter((c) => c.group === 'Actions')) },
  ].filter((g) => g.items.length)
}

function Title({ text, query }: { text: string; query: string }) {
  const needle = query.trim().toLowerCase()
  const at = needle ? text.toLowerCase().indexOf(needle) : -1
  if (at < 0) return text
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + needle.length)}</mark>{text.slice(at + needle.length)}</>
}

function Bar({ global }: { global: Command[] }) {
  const entities = useEntityCommands()
  const [query, setQuery] = useState('')
  const [page, setPage] = useState<Page | null>(null)
  const [active, setActive] = useState(0)
  const [registered] = useState(registeredCommands) // as they were when the bar opened
  const list = useRef<HTMLDivElement>(null)
  const glide = useRef<HTMLSpanElement>(null)
  const listId = useId()

  const all = useMemo(() => [...registered, ...global, ...entities], [registered, global, entities])
  const index = useMemo(() => all.map((cmd) => ({ cmd, text: cmd.title.toLowerCase(), extra: `${cmd.keywords ?? ''} ${cmd.group ?? ''}`.toLowerCase() })), [all])

  const groups = useMemo(() => {
    if (page) {
      const items = page.items(query.trim())
      return search(items.map((cmd) => ({ cmd, text: cmd.title.toLowerCase(), extra: (cmd.keywords ?? '').toLowerCase() })), page.free ? '' : query, true)
    }
    if (!query.trim()) return suggestions(all, [...registered, ...global.filter((c) => c.shortcut && c.when?.() && !c.id.startsWith('nav:'))])
    return search(index, query)
  }, [page, query, all, index, registered, global])
  const flat = groups.flatMap((g) => g.items)
  const current = flat[Math.min(active, flat.length - 1)] as Command | undefined

  // The highlight is one element that glides to the active row and takes its colour.
  useLayoutEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    const bar = glide.current
    if (!bar) return
    bar.style.opacity = row ? '1' : '0'
    if (!row) return
    bar.style.transform = `translateY(${row.offsetTop}px)`
    bar.style.setProperty('--row-accent', row.style.getPropertyValue('--row-accent'))
    if (row === list.current?.querySelector('[role="option"]')) list.current.scrollTop = 0 // keep the first heading in view
    else row.scrollIntoView({ block: 'nearest' })
    requestAnimationFrame(() => (bar.dataset.ready = '')) // no glide on the very first paint
  })

  function type(text: string) {
    setQuery(text)
    setActive(0)
  }
  function choose(cmd: Command, alt = false) {
    if (cmd.page && !alt) {
      setPage(cmd.page)
      return type('')
    }
    if (alt && !cmd.alt) return
    setOpen(null)
    runCommand(cmd, alt)
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 6, PageUp: -6 }[e.key]
    if (move && flat.length) {
      e.preventDefault()
      const next = Math.min(active, flat.length - 1) + move
      setActive(Math.abs(move) === 1 ? (next + flat.length) % flat.length : Math.max(0, Math.min(flat.length - 1, next)))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (current) choose(current, mac ? e.metaKey : e.ctrlKey)
    } else if (e.key === 'Escape' || (e.key === 'Backspace' && !query && page)) {
      e.preventDefault()
      if (page) {
        setPage(null)
        type('')
      } else setOpen(null)
    }
  }

  const position = new Map(flat.map((cmd, i) => [cmd, i]))
  return (
    <Dialog aria-label="Command bar" className={styles.dialog}>
      <div className={styles.field}>
        <Icon name="search" size={22} className={styles.glass} />
        {page && <span className={styles.crumb}>{page.title}</span>}
        <input
          autoFocus
          className={styles.input}
          role="combobox"
          aria-label={page ? page.title : 'Search and run commands'}
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={current ? `${listId}-${Math.min(active, flat.length - 1)}` : undefined}
          placeholder={page ? page.placeholder : 'Where to, or what to do?'}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <Keys of="Escape" />
      </div>
      <div ref={list} id={listId} role="listbox" aria-label="Results" className={styles.list}>
        <span ref={glide} className={styles.glide} aria-hidden />
        {groups.map((g) => (
          <div key={g.title} role="group" aria-label={g.title}>
            <div className={styles.heading} aria-hidden>{g.title}</div>
            {g.items.map((cmd) => {
              const i = position.get(cmd)!
              const on = cmd === current
              return (
                <div
                  key={cmd.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={on}
                  className={styles.row}
                  style={{ '--row-accent': cmd.accent ?? 'var(--accent)' } as CSSProperties}
                  onPointerMove={() => active !== i && setActive(i)}
                  onClick={(e) => choose(cmd, mac ? e.metaKey : e.ctrlKey)}
                >
                  <span className={styles.tile}><Icon name={cmd.icon ?? 'right'} size={16} /></span>
                  <span className={styles.title}><Title text={cmd.title} query={page?.free ? '' : query} /></span>
                  {cmd.hint && <span className={styles.hint} data-money={cmd.money ? '' : undefined}>{cmd.hint}</span>}
                  {cmd.shortcut && <Keys of={cmd.shortcut} />}
                  {cmd.page && <Icon name="right" size={14} className={styles.more} />}
                </div>
              )
            })}
          </div>
        ))}
        {!flat.length && (
          <p className={styles.empty}>{page?.free && !query.trim() ? 'Type a name, then press Enter.' : <>Nothing matches “{query.trim()}”. Try a place, an account, a payee or an action.</>}</p>
        )}
      </div>
      <footer className={styles.foot}>
        <span><Keys of="ArrowUp" /><Keys of="ArrowDown" /> move</span>
        <span><Keys of="Enter" /> {current?.page ? 'next step' : 'open'}</span>
        {current?.alt && <span><Keys of="mod+Enter" /> {current.alt.label.toLowerCase()}</span>}
        {page && <span><Keys of="Escape" /> back</span>}
        <span className={styles.count} role="status">{flat.length ? `${flat.length} ${flat.length === 1 ? 'result' : 'results'}` : 'No results'}</span>
      </footer>
    </Dialog>
  )
}

/** The Cmd/Ctrl+K palette. `global` are the always-loaded commands; the rest load when it opens. */
export function CommandBar({ global }: { global: Command[] }) {
  const open = useOpen() === 'bar'
  // Each opening starts clean, also when it is reopened while still fading out (the modal is not remounted then).
  const [opening, setOpening] = useState({ open, n: 0 })
  if (opening.open !== open) setOpening({ open, n: opening.n + (open ? 1 : 0) })
  return (
    <ModalOverlay isOpen={open} onOpenChange={(open) => !open && setOpen(null)} isDismissable isKeyboardDismissDisabled className={styles.overlay}>
      <Modal className={styles.modal}>
        <Bar key={opening.n} global={global} />
      </Modal>
    </ModalOverlay>
  )
}
