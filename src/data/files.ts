import { useQuery } from '@tanstack/react-query'
import type { ImportStep } from '@actual-app/core/types/server-events'
import { listen, send } from '../engine'
import { switched, useBudgets } from './budgetFile'
import { queryClient } from './client'
import { useServer } from './server'

/**
 * local: only in this browser. synced: here and on the server. remote: on the server, not downloaded yet.
 * detached: the server copy was reset from another device, this copy no longer follows it.
 * broken: was synced, but the server no longer has it. unknown: was synced, the server cannot be asked right now.
 */
export type FileState = 'local' | 'synced' | 'remote' | 'detached' | 'broken' | 'unknown'
export type BudgetFileInfo = {
  /** Stable key for lists. */
  key: string
  /** Local id; missing for files that are only on the server. */
  id?: string
  cloudFileId?: string
  name: string
  state: FileState
  /** Encrypted on the server. */
  encrypted: boolean
  /** Encrypted, and this browser does not hold the key yet. */
  needsKey: boolean
  owner?: string
}

/** Files on the sync server. `null` when signed out or the server cannot be reached. */
export function useRemoteFiles() {
  const { data: server } = useServer()
  return useQuery({ queryKey: ['remote-files'], queryFn: () => send('get-remote-files'), enabled: server?.status === 'signed-in' })
}

/** Local and server files merged into one list, the way Actual reconciles them. */
export function useAllFiles(): BudgetFileInfo[] | undefined {
  const { data: local } = useBudgets()
  const { data: server } = useServer()
  const remote = useRemoteFiles()
  if (!local || !server || (server.status === 'signed-in' && remote.isPending)) return undefined
  const remotes = server.status === 'signed-in' ? (remote.data ?? null) : null
  const seen = new Set<string>()
  const files = local.map((f): BudgetFileInfo => {
    const base = { key: f.id, id: f.id, name: f.name, cloudFileId: f.cloudFileId, encrypted: !!f.encryptKeyId, needsKey: false }
    if (!f.cloudFileId || !f.groupId) return { ...base, state: 'local' }
    if (!remotes) return { ...base, state: 'unknown' }
    const r = remotes.find((x) => x.fileId === f.cloudFileId && !x.deleted)
    if (!r) return { ...base, state: 'broken' }
    seen.add(r.fileId)
    return { ...base, name: r.name, encrypted: !!r.encryptKeyId, needsKey: !!r.encryptKeyId && !r.hasKey, owner: r.owner, state: r.groupId === f.groupId ? 'synced' : 'detached' }
  })
  for (const r of remotes ?? []) {
    if (r.deleted || seen.has(r.fileId)) continue
    files.push({ key: r.fileId, cloudFileId: r.fileId, name: r.name, state: 'remote', encrypted: !!r.encryptKeyId, needsKey: !!r.encryptKeyId && !r.hasKey, owner: r.owner })
  }
  return files.sort((a, b) => a.name.localeCompare(b.name))
}

/** An engine failure with its code (`decrypt-failure`, `file-exists`, `not-ynab4`, ...) in `reason`. */
export class FileError extends Error {
  reason: string
  constructor(reason: string) {
    super(reason)
    this.reason = reason
  }
}
function check(res: { error?: string | { reason: string } } | void) {
  if (res?.error) throw new FileError(typeof res.error === 'string' ? res.error : res.error.reason)
}

/** Download a server file and open it. With `localId`, replaces that local copy (revert to the server's version). */
export async function downloadBudget(cloudFileId: string, localId?: string) {
  try {
    check(await send('download-budget', { cloudFileId, localId }))
  } finally {
    await switched()
  }
}

/**
 * Put a local file from the picker on the server. It ends up open: the browser engine can only read a
 * budget's database once it has been opened, so this opens it, uploads, and starts syncing.
 */
export async function uploadClosedBudget(id: string) {
  check(await send('load-budget', { id }))
  try {
    check(await send('upload-budget'))
  } finally {
    await switched()
  }
}

/** Delete this browser's copy (`id`), the server's copy (`cloudFileId`), or both. */
export async function deleteBudget(target: { id?: string; cloudFileId?: string }) {
  const res = await send('delete-budget', target)
  await queryClient.invalidateQueries()
  if (res === 'fail') throw new FileError('delete-failed')
}

/** Copy a local budget under a new name. The copy is local only. */
export async function duplicateBudget(id: string, newName: string) {
  await send('duplicate-budget', { id, newName, cloudSync: false, open: 'none' })
  await queryClient.invalidateQueries()
}

export type ImportType = 'ynab4' | 'ynab5' | 'actual'
export type ImportProgress = { step: ImportStep; current: number; total: number; done: number }

/** Import a YNAB4 zip, a nYNAB json export or an Actual export zip as a new budget, and open it. */
export async function importBudget(type: ImportType, file: File, onProgress?: (p: ImportProgress) => void) {
  const stop = onProgress && listen('import-progress', (e) => onProgress({ step: e.step, current: e.current, total: e.total, done: e.overallTotal ? e.overallCurrent / e.overallTotal : 0 }))
  try {
    check(await send('import-budget', { type, buffer: await file.arrayBuffer(), filename: file.name }))
  } finally {
    stop?.()
    await switched()
  }
}

/** Download the open budget as a zip (database and metadata), the format "Import, Actual" reads back. */
export async function exportBudget(budgetName: string) {
  const res = await send('export-budget')
  if ('error' in res || !res.data) throw new FileError('export-failed')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([new Uint8Array(res.data)], { type: 'application/zip' }))
  a.download = `${new Date().toISOString().slice(0, 10)}-${budgetName.replace(/[^\p{L}\p{N} _-]/gu, '')}.zip`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
