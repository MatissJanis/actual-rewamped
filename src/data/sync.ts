import { useSyncExternalStore } from 'react'
import { listen, send } from '../engine'
import { invalidateAll } from './client'

/** What the engine last said about syncing the open budget. `subtype` is its error code (`network`, `out-of-sync`, ...). */
export type SyncState = {
  phase: 'idle' | 'syncing' | 'synced' | 'error' | 'unauthorized'
  subtype?: string
  /** True when a failed sync could not encrypt or decrypt because this browser has no key. */
  missingKey?: boolean
  /** When the last successful sync finished (epoch ms). */
  at?: number
}

let state: SyncState = { phase: 'idle' }
const subscribers = new Set<() => void>()
function set(next: SyncState) {
  state = next
  subscribers.forEach((fn) => fn())
}

listen('sync-event', (e) => {
  if (e.type === 'start') set({ ...state, phase: 'syncing' })
  else if (e.type === 'success') set({ phase: e.syncDisabled ? 'idle' : 'synced', at: Date.now() })
  else if (e.type === 'unauthorized') set({ phase: 'unauthorized' })
  else if (e.type === 'error') set({ phase: 'error', subtype: e.subtype ?? 'unknown', missingKey: !!(e.meta as { isMissingKey?: boolean } | undefined)?.isMissingKey })
})

/** Live sync status of the open budget. Whether the file syncs at all is a separate question: see `useBudgetFile().cloudFileId`. */
export const useSyncState = () => useSyncExternalStore((fn) => (subscribers.add(fn), () => void subscribers.delete(fn)), () => state)

/**
 * Turn syncing on for the budget that was just opened, if it lives on the server, and run the first sync.
 * The browser engine opens every file with syncing paused, so this runs after each open.
 */
export async function startSync() {
  set({ phase: 'idle' })
  const [prefs, url] = await Promise.all([send('load-prefs'), send('get-server-url')])
  if (prefs?.cloudFileId && url) void send('sync-budget')
}

type Result = { error?: { reason: string; meta?: unknown } }
function check(res: Result | void) {
  if (res?.error) throw new Error(res.error.reason)
}

/** Sync right now. Problems arrive through `useSyncState`, like any other sync. */
export const syncNow = () => send('sync').then(() => undefined)

/** Put the open budget on the server (first upload, or again after the server lost it), then start syncing it. */
export async function uploadBudget() {
  check(await send('upload-budget'))
  await send('sync-budget')
  await invalidateAll()
}

/** Make this browser's copy the one true version on the server. Every other device has to download it again. */
export async function resetSync() {
  check(await send('sync-reset'))
  await send('sync-budget')
  await invalidateAll()
}

/** Ask the engine to rebuild its sync bookkeeping, then try again. The gentle fix for "out of sync". */
export async function repairSync() {
  await send('sync-repair')
  await send('sync')
}

/** Encrypt the open budget with a new password (first time, or to change it). Resets sync as a side effect. */
export async function makeKey(password: string) {
  check(await send('key-make', { password }))
  await send('sync-budget')
  await invalidateAll()
}

/** Check a password against a server file's key and keep the key if it fits. Works with or without a budget open. */
export async function testKey(password: string, cloudFileId?: string) {
  check(await send('key-test', { password, cloudFileId }))
  await invalidateAll()
}

// Like the official client: sync when the window gets attention again, and when the network returns.
const wake = () => void send('app-focused').catch(() => {})
addEventListener('focus', wake)
addEventListener('online', wake)
