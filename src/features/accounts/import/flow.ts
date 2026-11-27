import type { Handlers } from '@actual-app/core/types/handlers'
import type { SyncedPrefs } from '@actual-app/core/types/prefs'
import { mutate } from '../../../data'
import { send } from '../../../engine'
import { fittingDateFormats, guessMapping, hasParsedDates, isDateFormat, noMapping } from './parse'
import type { Built, DateFormat, FileType, Mapping, Raw } from './parse'

// The engine side of a file import: hand the file to Actual's parsers, ask its reconciliation what each row
// would do (preview), then run that same reconciliation for real. Nothing here matches or dedupes by hand.

type ParseOptions = Parameters<Handlers['transactions-parse-file']>[0]['options']
type ImportArgs = Parameters<Handlers['transactions-import']>[0]

// A picked or dropped file waiting for the import screen (a File cannot travel in a URL).
let pending: { accountId: string; file: File } | null = null
export const setPendingFile = (accountId: string, file: File) => void (pending = { accountId, file })
export function takePendingFile(accountId: string) {
  const file = pending?.accountId === accountId ? pending.file : null
  pending = null
  return file
}

export const ACCEPT = '.csv,.tsv,.qif,.ofx,.qfx,.xml'

export type Settings = {
  // read by the parser
  delimiter: string
  encoding: string
  hasHeaderRow: boolean
  skipStartLines: number
  skipEndLines: number
  fallbackMissingPayeeToMemo: boolean
  swapPayeeAndMemo: boolean
  importNotes: boolean
  // applied to the parsed rows. null means "work it out from the file".
  mapping: Mapping | null
  dateFormat: DateFormat | null
  /** What this account used last time. Used when it reads every date in this file. */
  savedDateFormat: DateFormat | null
  splitMode: boolean | null
  inOutMode: boolean
  outValue: string
  flipAmount: boolean
  multiplier: string
  // how rows meet what is already in the account
  reconcile: boolean
  reimportDeleted: boolean
  cleared: boolean
  startDate: string | null
}

/**
 * A look at the first lines: the most common of the usual separators (Actual assumes a comma; a semicolon file would
 * arrive as one big column), and whether the first line is data rather than a header (it holds a bare number).
 */
export async function sniff(file: File) {
  const lines = (await file.slice(0, 4096).text()).split(/\r?\n/).slice(0, 5)
  const head = lines.join('\n')
  const count = (d: string) => head.split(d).length - 1
  const delimiter = [',', ';', '\t', '|'].reduce((best, d) => (count(d) > count(best) ? d : best), ',')
  return { delimiter, has: (d: string) => count(d) > 0, headerless: lines[0].split(delimiter).some((cell) => /^"?[-+]?\d[\d.,]*"?$/.test(cell.trim())) }
}

const swapKey = (type: FileType) => (type === 'qif' ? 'qif' : type === 'xml' ? 'camt' : 'ofx')

/** Where Actual starts for this account and file type: what was used last time (synced prefs), else its defaults. */
export function initialSettings(prefs: SyncedPrefs, accountId: string, type: FileType, name: string, sniffed: Awaited<ReturnType<typeof sniff>>): Settings {
  const p = (key: string) => (prefs as Record<string, string | undefined>)[key]
  const savedMapping = (() => {
    try {
      return type === 'csv' && p(`csv-mappings-${accountId}`) ? { ...noMapping, ...(JSON.parse(p(`csv-mappings-${accountId}`)!) as Partial<Mapping>) } : null
    } catch {
      return null
    }
  })()
  const savedDate = p(`parse-date-${accountId}-${type}`)
  // Last time's layout only counts if this file can be laid out that way: a bank can change its export, or this is another bank's file.
  const savedDelimiter = p(`csv-delimiter-${accountId}`)
  const layoutFits = !!savedDelimiter && sniffed.has(savedDelimiter)
  return {
    delimiter: layoutFits ? savedDelimiter : /\.tsv$/i.test(name) ? '\t' : sniffed.delimiter,
    encoding: 'auto',
    hasHeaderRow: layoutFits && p(`csv-has-header-${accountId}`) ? p(`csv-has-header-${accountId}`) !== 'false' : !sniffed.headerless,
    skipStartLines: (layoutFits && parseInt(p(`csv-skip-start-lines-${accountId}`) ?? '', 10)) || 0,
    skipEndLines: (layoutFits && parseInt(p(`csv-skip-end-lines-${accountId}`) ?? '', 10)) || 0,
    fallbackMissingPayeeToMemo: p(`ofx-fallback-missing-payee-${accountId}`) !== 'false',
    swapPayeeAndMemo: p(`${swapKey(type)}-swap-payee-memo-${accountId}`) === 'true',
    importNotes: true,
    mapping: savedMapping,
    dateFormat: null,
    savedDateFormat: isDateFormat(savedDate) ? savedDate : null,
    splitMode: null,
    inOutMode: type === 'csv' && p(`csv-in-out-mode-${accountId}`) === 'true',
    outValue: p(`csv-out-value-${accountId}`) ?? '',
    flipAmount: (type === 'csv' || type === 'qif') && p(`flip-amount-${accountId}-${type}`) === 'true',
    multiplier: '',
    reconcile: true,
    reimportDeleted: (p(`import-reimport-deleted-${accountId}`) || 'true') === 'true',
    cleared: true,
    startDate: null,
  }
}

/** Only the options the parser for this file type reads, so changing an unrelated one does not parse the file again. */
function parseOptions(type: FileType, s: Settings): ParseOptions {
  if (type === 'csv') return { delimiter: s.delimiter, encoding: s.encoding, hasHeaderRow: s.hasHeaderRow, skipStartLines: s.skipStartLines, skipEndLines: s.skipEndLines }
  if (type === 'qif' || type === 'xml') return { importNotes: s.importNotes, swapPayeeAndMemo: s.swapPayeeAndMemo }
  return { importNotes: s.importNotes, swapPayeeAndMemo: s.swapPayeeAndMemo, fallbackMissingPayeeToMemo: s.fallbackMissingPayeeToMemo }
}
export const parseKey = (type: FileType, s: Settings) => JSON.stringify(parseOptions(type, s))

/** Give the file to the engine (its parsers read from its own file system) and parse it. Throws a sentence on failure. */
export async function parseFile(file: File, type: FileType, s: Settings): Promise<Raw[]> {
  await send('upload-file-web', { filename: file.name, contents: await file.arrayBuffer() })
  const res = await send('transactions-parse-file', { filepath: `/uploads/${file.name}`, options: parseOptions(type, s) })
  if (res.errors.length) throw new Error(res.errors[0].message || 'This file could not be read')
  return (res.transactions ?? []) as Raw[]
}

/** The mapping, date format and layout actually in force: the user's choice, else last time's if it still fits this file, else a guess. */
export function resolve(type: FileType, s: Settings, rows: Raw[]) {
  const guess = type === 'csv' ? guessMapping(rows) : null
  const columns = rows.length ? Object.keys(rows[0]) : []
  const fits = (m: Mapping) => Object.values(m).every((c) => c === null || columns.includes(c))
  const mapping = type !== 'csv' ? null : s.mapping && fits(s.mapping) ? s.mapping : guess
  const splitMode = type === 'csv' && (s.splitMode ?? !!(mapping?.inflow || mapping?.outflow))
  const dateColumn = type === 'csv' ? mapping?.date : 'date'
  const fitting = hasParsedDates(type) || dateColumn == null ? [] : fittingDateFormats(rows.map((r) => r[dateColumn]))
  const saved = s.savedDateFormat && fitting.includes(s.savedDateFormat) ? s.savedDateFormat : null
  const dateFormat = hasParsedDates(type) ? null : (s.dateFormat ?? saved ?? fitting[0] ?? s.savedDateFormat ?? 'mm dd yyyy')
  return { mapping, splitMode, dateFormat, columns, ambiguousDates: !s.dateFormat && !saved && fitting.length > 1 }
}

/** What reconciliation will do with a row. `match` is the existing transaction it lines up with. */
export type Fate = { kind: 'new' } | { kind: 'match'; match: Existing } | { kind: 'duplicate' } | { kind: 'deleted' }
export type Existing = { date: string; payee_name?: string | null; notes?: string | null; amount: number }
/** What the user wants done with a row. `merge` only exists for a match; `add` forces a new transaction next to what is there. */
export type Choice = 'import' | 'merge' | 'add' | 'skip'
export const defaultChoice = (fate: Fate): Choice => (fate.kind === 'new' ? 'import' : fate.kind === 'match' ? 'merge' : 'skip')

type Wire = ImportArgs['transactions'][number] & { trx_id?: string; forceAddTransaction?: boolean; skipTransaction?: boolean }
const wire = (r: Built, cleared: boolean): Wire =>
  ({ date: r.date!, amount: r.amount!, payee_name: r.payee ?? undefined, imported_payee: r.imported_payee, notes: r.notes ?? undefined, category: r.category ?? undefined, imported_id: r.imported_id, cleared }) as Wire

/** Ask the engine, without changing anything, how each row lines up with the account. Rows it says nothing about are new. */
export async function preview(accountId: string, rows: Built[], s: Settings): Promise<Map<string, Fate>> {
  const res = await send('transactions-import', { accountId, transactions: rows.map((r) => ({ ...wire(r, s.cleared), trx_id: r.key })), isPreview: true, opts: { reimportDeleted: s.reimportDeleted } })
  if (res.errors.length) throw new Error(res.errors[0].message)
  const fates = new Map<string, Fate>()
  for (const entry of res.updatedPreview) {
    const key = (entry.transaction as { trx_id?: string }).trx_id
    if (!key) continue
    // the engine hands back the existing transaction with its amount already in currency units
    const ex = entry.existing as unknown as (Existing & { payee_name?: string }) | undefined
    fates.set(key, entry.tombstone ? { kind: 'deleted' } : entry.ignored ? { kind: 'duplicate' } : ex ? { kind: 'match', match: { ...ex, amount: Math.round(ex.amount * 100) } } : { kind: 'new' })
  }
  return fates
}

/**
 * Import for real. `rows` must be the same rows, in the same order, the preview saw, so every row meets the same match.
 * With reconciliation off every chosen row is added as it is (still through the engine's import, so rules run and undo works).
 */
export async function commit(accountId: string, rows: Built[], choices: Map<string, Choice>, fates: Map<string, Fate>, s: Settings) {
  const transactions: Wire[] = []
  for (const r of rows) {
    const choice = choices.get(r.key) ?? 'skip'
    const t = wire(r, s.cleared)
    if (!s.reconcile) {
      if (choice !== 'skip') transactions.push({ ...t, forceAddTransaction: true })
      continue
    }
    const kind = fates.get(r.key)?.kind ?? 'new'
    if (kind === 'new' || kind === 'deleted') {
      if (choice !== 'skip') transactions.push(t)
    } else if (choice === 'add') transactions.push({ ...t, forceAddTransaction: true })
    // a skipped match is still sent, flagged, so it keeps its match and the rows after it line up as in the preview
    else if (kind === 'match' && choice === 'skip') transactions.push({ ...t, skipTransaction: true })
    else transactions.push(t)
  }
  const res = await mutate('transactions-import', { accountId, transactions, isPreview: false, opts: { reimportDeleted: s.reimportDeleted } })
  if (res.errors.length) throw new Error(res.errors[0].message)
  return { added: res.added.length, updated: res.updated.length }
}

/** Remember this account's import options the way Actual does (synced prefs), writing only what changed. */
export async function savePrefs(prefs: SyncedPrefs, accountId: string, type: FileType, s: Settings, used: { mapping: Mapping | null; dateFormat: DateFormat | null }) {
  const next: Record<string, string> = { [`import-reimport-deleted-${accountId}`]: String(s.reimportDeleted) }
  if (!hasParsedDates(type) && used.dateFormat) next[`parse-date-${accountId}-${type}`] = used.dateFormat
  if (type === 'ofx' || type === 'qfx') next[`ofx-fallback-missing-payee-${accountId}`] = String(s.fallbackMissingPayeeToMemo)
  if (type !== 'csv') next[`${swapKey(type)}-swap-payee-memo-${accountId}`] = String(s.swapPayeeAndMemo)
  if (type === 'csv' || type === 'qif') next[`flip-amount-${accountId}-${type}`] = String(s.flipAmount)
  if (type === 'csv') {
    next[`csv-mappings-${accountId}`] = JSON.stringify(used.mapping)
    next[`csv-delimiter-${accountId}`] = s.delimiter
    next[`csv-has-header-${accountId}`] = String(s.hasHeaderRow)
    next[`csv-skip-start-lines-${accountId}`] = String(s.skipStartLines)
    next[`csv-skip-end-lines-${accountId}`] = String(s.skipEndLines)
    next[`csv-in-out-mode-${accountId}`] = String(s.inOutMode)
    next[`csv-out-value-${accountId}`] = s.outValue
  }
  const current = prefs as Record<string, string | undefined>
  for (const [id, value] of Object.entries(next)) {
    if (current[id] !== value) await send('preferences/save', { id: id as keyof SyncedPrefs, value })
  }
}
