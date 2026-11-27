import type { ReactNode } from 'react'

export type ConfirmOptions = { title: string; /** What will happen, in a sentence. */ body?: ReactNode; /** Names the action ("Delete payee"). Default "Confirm". */ confirmLabel?: string; cancelLabel?: string; /** Red confirm button, for destructive actions. */ danger?: boolean }
type Request = ConfirmOptions & { resolve: (ok: boolean) => void }

let current: Request | null = null
const subscribers = new Set<() => void>()
const set = (next: Request | null) => {
  current = next
  subscribers.forEach((fn) => fn())
}

export const confirmStore = {
  subscribe(fn: () => void) {
    subscribers.add(fn)
    return () => void subscribers.delete(fn)
  },
  get: () => current,
  answer(ok: boolean) {
    current?.resolve(ok)
    set(null)
  },
}

/** Ask before something irreversible: `if (await confirm({ title, body, confirmLabel, danger })) ...`. Resolves false on Cancel, Esc or a click outside. */
export function confirm(options: ConfirmOptions) {
  current?.resolve(false)
  return new Promise<boolean>((resolve) => set({ ...options, resolve }))
}
