// Persistent notices: for things that need reading or a decision, where a toast would vanish too soon.
// Free of React, like toast.ts, so any layer can raise one. <Notifications /> renders them.
export type Notice = {
  /** Raising a notice with an id that is already showing replaces it, so repeated events do not pile up. */
  id: string
  title: string
  message?: string
  tone: 'info' | 'warning' | 'error'
  /** The way out. The notice closes when the action finishes without throwing. */
  action?: { label: string; run: () => void | Promise<unknown> }
  /** A second, quieter way out. */
  secondary?: { label: string; run: () => void | Promise<unknown> }
}

let items: Notice[] = []
let nextId = 1
const subscribers = new Set<() => void>()
const emit = () => subscribers.forEach((fn) => fn())

export const noticeStore = {
  subscribe(fn: () => void) {
    subscribers.add(fn)
    return () => void subscribers.delete(fn)
  },
  get: () => items,
}

/** Show a notice that stays until dismissed. Returns its id. */
export function notify(notice: Omit<Notice, 'id' | 'tone'> & { id?: string; tone?: Notice['tone'] }) {
  const item: Notice = { tone: 'info', ...notice, id: notice.id ?? `n${nextId++}` }
  items = [...items.filter((n) => n.id !== item.id), item].slice(-4)
  emit()
  return item.id
}

/** Close a notice. With a prefix ending in `*` (`'sync-*'`), closes every notice whose id starts with it. */
export function dismissNotice(id: string) {
  const next = id.endsWith('*') ? items.filter((n) => !n.id.startsWith(id.slice(0, -1))) : items.filter((n) => n.id !== id)
  if (next.length === items.length) return
  items = next
  emit()
}
