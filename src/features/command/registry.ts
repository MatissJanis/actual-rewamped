import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { IconName } from '../../ui'

/** One thing the command bar can do. The same shape is used for built-in commands and for the ones features register. */
export type Command = {
  /** Stable across sessions (`account:<id>`, `budget.copy-last-month`); recents are remembered by it. */
  id: string
  title: string
  /** Heading it is listed under when searching. Registered commands default to "On this screen". */
  group?: string
  icon?: IconName
  /** A CSS colour for the row's tile and highlight. Defaults to the current accent. */
  accent?: string
  /** Quiet text on the right. `money` marks it as an amount, so privacy mode blurs it. */
  hint?: string
  money?: boolean
  /** Extra words to match on. */
  keywords?: string
  /**
   * `'t'`, `'?'`, `'mod+e'`, `'mod+shift+e'`, `'ArrowLeft'`, or a sequence `'g b'`. `mod` is Cmd on a Mac and Ctrl elsewhere.
   * Fires app-wide while the command is registered, except while typing or inside a table, menu or dialog. Listed in the help sheet.
   */
  shortcut?: string
  /** The shortcut is handled elsewhere (undo, privacy); only show it. */
  passive?: boolean
  /** Return false to switch off the shortcut for now (the command stays in the bar). */
  when?: () => boolean
  /** Only listed when the query matches, never in the empty state. */
  hidden?: boolean
  run?: () => void | Promise<unknown>
  /** Cmd/Ctrl+Enter: a second thing to do with the same result. */
  alt?: { label: string; run: () => void | Promise<unknown> }
  /** Instead of running, open a second step inside the bar. */
  page?: Page
}

export type Page = {
  title: string
  placeholder: string
  /** The choices. With `free`, they are built from the typed text instead of being filtered by it. */
  items: (query: string) => Command[]
  free?: boolean
}

// ---------------------------------------------------------------- what is open

type Open = 'bar' | 'help' | null
let open: Open = null
const subscribers = new Set<() => void>()
export function setOpen(next: Open) {
  open = next
  subscribers.forEach((fn) => fn())
}
export const useOpen = () => useSyncExternalStore((fn) => (subscribers.add(fn), () => void subscribers.delete(fn)), () => open)
export const isOpen = () => open
export const openCommandBar = () => setOpen('bar')
export const openShortcuts = () => setOpen('help')

// ---------------------------------------------------------------- commands registered by features

const registered = new Set<{ current: Command[] }>()

/**
 * Offer commands (and their shortcuts) while the calling component is mounted. They lead the command bar as
 * "On this screen" and appear in the shortcuts help sheet. Pass a fresh array each render; no memo needed.
 */
export function useCommands(commands: Command[]) {
  const ref = useRef(commands)
  useEffect(() => {
    ref.current = commands
  })
  useEffect(() => {
    registered.add(ref)
    return () => void registered.delete(ref)
  }, [])
}
export const registeredCommands = () => [...registered].flatMap((r) => r.current)

// ---------------------------------------------------------------- shortcuts

export const mac = /Mac|iPhone|iPad/.test(navigator.platform)

/** The pressed key in the same spelling as `Command.shortcut` (`mod+shift+p`, `?`, `ArrowLeft`). */
export function chord(e: KeyboardEvent) {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  // Shift is part of the character for symbols ("?"), and a modifier for letters, digits and named keys.
  const shift = e.shiftKey && (key.length > 1 || /[a-z0-9]/.test(key))
  const other = mac ? e.ctrlKey : e.metaKey // the modifier that is not ours belongs to the OS
  return `${other ? 'os+' : ''}${(mac ? e.metaKey : e.ctrlKey) ? 'mod+' : ''}${e.altKey ? 'alt+' : ''}${shift ? 'shift+' : ''}${key}`
}

const keyNames: Record<string, string> = {
  mod: mac ? '⌘' : 'Ctrl', shift: mac ? '⇧' : 'Shift', alt: mac ? '⌥' : 'Alt', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
  Enter: '↵', Escape: 'Esc', ' ': 'Space',
}
/** `'g b'` → `[['G'], ['B']]`, `'mod+shift+p'` → `[['⇧', '⌘', 'P']]`: steps of a sequence, each a list of keycaps. */
export function keycaps(shortcut: string) {
  return shortcut.split(' ').map((step) => {
    const caps = (step === '+' ? ['+'] : step.split('+')).map((k) => keyNames[k] ?? (k.length === 1 ? k.toUpperCase() : k))
    const rank = (cap: string) => ('⌥⇧⌘'.indexOf(cap) + 4) % 4 // Mac order: option, shift, command, then the key
    return mac ? caps.toSorted((a, b) => rank(a) - rank(b)) : caps
  })
}

// ---------------------------------------------------------------- recents

const RECENT = 'command.recent'
export function recentIds(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RECENT) ?? '[]')
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
export function remember(id: string) {
  try {
    localStorage.setItem(RECENT, JSON.stringify([id, ...recentIds().filter((x) => x !== id)].slice(0, 8)))
  } catch {
    /* private window: recents just do not persist */
  }
}

// ---------------------------------------------------------------- running

/** Run a command (or its Cmd/Ctrl+Enter alternative) and remember it for the "Recent" list. */
export function runCommand(command: Command, alt = false) {
  remember(command.id)
  try {
    // built-in commands report their own failures (mutate toasts); anything else at least reaches the console
    void Promise.resolve((alt ? command.alt?.run : command.run)?.()).catch((e: unknown) => console.error(e))
  } catch (e) {
    console.error(e)
  }
}
