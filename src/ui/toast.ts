// The imperative half of notifications, kept free of React so the data layer can use it. <Toaster /> renders it.
export type ToastItem = { id: number; message: string; tone: 'info' | 'error' }

let items: ToastItem[] = []
let nextId = 1
const subscribers = new Set<() => void>()
const emit = () => subscribers.forEach((fn) => fn())

export const toastStore = {
  subscribe(fn: () => void) {
    subscribers.add(fn)
    return () => void subscribers.delete(fn)
  },
  get: () => items,
  dismiss(id: number) {
    items = items.filter((t) => t.id !== id)
    emit()
  },
}

/** Show a short message at the bottom of the screen. Call it from anywhere. Errors stay a little longer. */
export function toast(message: string, opts: { tone?: ToastItem['tone'] } = {}) {
  const item: ToastItem = { id: nextId++, message, tone: opts.tone ?? 'info' }
  items = [...items.slice(-2), item] // at most three on screen
  emit()
  setTimeout(() => toastStore.dismiss(item.id), item.tone === 'error' ? 6000 : 3200)
}
