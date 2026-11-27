import { QueryClient } from '@tanstack/react-query'
import type { Query } from '@tanstack/react-query'
import { listen, send } from '../engine'
import { toast } from '../ui/toast'

// Data never goes stale on a timer: it is refetched when the engine says something changed.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchOnWindowFocus: false } },
})

const lazy = (query: Query) => query.meta?.lazy === true

/**
 * Refetch every mounted query. Mutations and engine events both end up here.
 * A query with `meta: { lazy: true }` (a slow engine call) is only marked stale: it refetches when it is next mounted, or when
 * its screen asks, so it does not sit in the engine's queue behind every edit.
 */
export const invalidateAll = () => {
  void queryClient.invalidateQueries({ predicate: lazy, refetchType: 'none' })
  return queryClient.invalidateQueries({ predicate: (query) => !lazy(query) })
}

/**
 * Change data: calls an engine handler, then refetches every query.
 * Resolves once the screen data is fresh. On failure it shows an error toast and rethrows.
 */
export const mutate = (async (...args: Parameters<typeof send>) => {
  writing++
  try {
    return await send(...args)
  } catch (err) {
    // Engine errors arrive as plain objects, not Error instances.
    toast((err as { message?: string } | null)?.message || 'Something went wrong', { tone: 'error' })
    throw err
  } finally {
    writing--
    await invalidateAll()
  }
}) as typeof send

// Engine events raised by our own write arrive before its reply; `mutate` refetches once when it settles,
// so refetching for them as well would load and render everything twice.
let writing = 0

/**
 * Run an engine call whose own events need no refetch: opening a budget file announces its spreadsheet (`cells-changed`)
 * before anything of that file has been read, and refetching for it loaded every first query twice.
 */
export async function quietly<T>(call: Promise<T>): Promise<T> {
  writing++
  try {
    return await call
  } finally {
    writing--
  }
}

// The single place engine pushes turn into refetches (sync from other devices, undo, background jobs).
// Coalesced because one change emits a burst of events.
let queued = false
function invalidateSoon() {
  if (queued || writing) return
  queued = true
  setTimeout(() => {
    queued = false
    void invalidateAll()
  }, 30)
}
listen('sync-event', (e) => {
  if (e.type === 'applied' || e.type === 'success') invalidateSoon()
})
listen('cells-changed', invalidateSoon)
listen('undo-event', invalidateSoon)
listen('prefs-updated', invalidateSoon)
