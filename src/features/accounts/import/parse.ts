import { amountToInteger, looselyParseAmount } from '@actual-app/core/shared/util'

// What turns a parsed file row into a transaction. Ported from the official client's import dialog
// (`ImportTransactionsModal/utils.ts`), so the same file with the same options gives the same result as Actual.

export type FileType = 'csv' | 'qif' | 'ofx' | 'qfx' | 'xml'
/** `.tsv` is a CSV with tabs; anything unknown is left for the engine to refuse. */
export function fileType(name: string): FileType | null {
  const ext = /\.([^.]*)$/.exec(name)?.[1].toLowerCase()
  if (ext === 'tsv') return 'csv'
  return ext === 'csv' || ext === 'qif' || ext === 'ofx' || ext === 'qfx' || ext === 'xml' ? ext : null
}
/** OFX and CAMT carry real dates; CSV and QIF carry text that needs a date format. */
export const hasParsedDates = (type: FileType) => type === 'ofx' || type === 'qfx' || type === 'xml'

export const dateFormats = [
  { id: 'yyyy mm dd', label: 'YYYY MM DD' },
  { id: 'yy mm dd', label: 'YY MM DD' },
  { id: 'mm dd yyyy', label: 'MM DD YYYY' },
  { id: 'mm dd yy', label: 'MM DD YY' },
  { id: 'dd mm yyyy', label: 'DD MM YYYY' },
  { id: 'dd mm yy', label: 'DD MM YY' },
] as const
export type DateFormat = (typeof dateFormats)[number]['id']
export const isDateFormat = (f: unknown): f is DateFormat => dateFormats.some((d) => d.id === f)

const monthNames: [RegExp, string][] = [
  [/\bjan(\.|uary)?\b/i, '01'], [/\bfeb(\.|ruary)?\b/i, '02'], [/\bmar(\.|ch)?\b/i, '03'], [/\bapr(\.|il)?\b/i, '04'],
  [/\bmay\.?\b/i, '05'], [/\bjun(\.|e)?\b/i, '06'], [/\bjul(\.|y)?\b/i, '07'], [/\baug(\.|ust)?\b/i, '08'],
  [/\bsep(\.|t\.?|tember)?\b/i, '09'], [/\boct(\.|ober)?\b/i, '10'], [/\bnov(\.|ember)?\b/i, '11'], [/\bdec(\.|ember)?\b/i, '12'],
]

/** Text in the given day / month / year order to `'YYYY-MM-DD'`, or null when it is not a real date. */
export function parseDate(text: unknown, order: DateFormat): string | null {
  if (typeof text !== 'string') return null
  const groups = (a: number, b: number) => {
    const parts = monthNames.reduce((s, [re, n]) => s.replace(re, n), text).replace(/^[^\d]+/, '').replace(/[^\d]+$/, '').split(/[^\d]+/)
    if (parts.length >= 3) return parts.slice(0, 3)
    const digits = text.replace(/[^\d]/g, '')
    return [digits.slice(0, a), digits.slice(a, a + b), digits.slice(a + b)]
  }
  const p = order === 'yyyy mm dd' ? groups(4, 2) : groups(2, 2)
  const [y, m, d] =
    order === 'dd mm yyyy' ? [p[2], p[1], p[0]]
    : order === 'dd mm yy' ? [`20${p[2]}`, p[1], p[0]]
    : order === 'yyyy mm dd' ? [p[0], p[1], p[2]]
    : order === 'yy mm dd' ? [`20${p[0]}`, p[1], p[2]]
    : order === 'mm dd yy' ? [`20${p[2]}`, p[0], p[1]]
    : [p[2], p[0], p[1]]
  const day = `${y}-${(m ?? '').padStart(2, '0')}-${(d ?? '').padStart(2, '0')}`
  // a real calendar day survives the round trip; 2026-02-30 does not
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const check = new Date(`${day}T00:00:00Z`)
  return !Number.isNaN(check.getTime()) && check.toISOString().slice(0, 10) === day ? day : null
}

/** A row as the engine parsed it: CSV columns by header (or by position without a header row), or ready-made fields for the bank formats. */
export type Raw = Record<string, unknown>

export type Mapping = { date: string | null; amount: string | null; payee: string | null; notes: string | null; category: string | null; inOut: string | null; inflow: string | null; outflow: string | null }
export type MappingField = keyof Mapping
export const noMapping: Mapping = { date: null, amount: null, payee: null, notes: null, category: null, inOut: null, inflow: null, outflow: null }

/** The date formats every one of these date texts fits, in Actual's order of preference. */
export const fittingDateFormats = (dates: unknown[]) => dateFormats.map((f) => f.id).filter((f) => dates.length > 0 && dates.every((d) => parseDate(d, f) !== null))

/** Actual's column guessing, from the names in the header and the look of the first row. */
export function guessMapping(rows: Raw[]): Mapping {
  if (!rows.length) return noMapping
  const fields = Object.entries(rows[0])
  const named = (re: RegExp) => fields.find(([name]) => re.test(name))?.[0] ?? null
  const looks = (re: RegExp) => fields.find(([, v]) => re.test(String(v)))?.[0] ?? null
  const not = (...taken: (string | null)[]) => fields.find(([name]) => !taken.includes(name))?.[0] ?? null

  const date = named(/date/i) ?? looks(/^\d+[-/.]\d+[-/.]\d+$/)
  // Banks that give money out and money in as two columns: Actual makes you tick "split"; the names are clear enough to do it for you.
  const outflow = named(/debit|outflow|paid out|withdraw/i)
  const inflow = named(/credit|inflow|paid in|deposit/i)
  const split = !named(/amount/i) && !!outflow && !!inflow && outflow !== inflow
  const amount = split ? null : (named(/amount/i) ?? fields.find(([name, v]) => name !== date && /^-?[.,\d]+$/.test(String(v)))?.[0] ?? null)
  const money = split ? [outflow, inflow] : [amount]
  const category = named(/category/i)
  const payee = named(/payee/i) ?? not(date, category, ...money)
  const notes = named(/notes|memo/i) ?? not(date, category, payee, ...money)
  const inOut = not(date, payee, notes, category, ...money)
  return { date, amount, payee, notes, category, inOut, inflow: split ? inflow : null, outflow: split ? outflow : null }
}

export type AmountOptions = { splitMode: boolean; inOutMode: boolean; outValue: string; flipAmount: boolean; multiplier: string }

const num = (v: unknown, map: (n: number) => number) => {
  const n = typeof v === 'string' ? looselyParseAmount(v) : typeof v === 'number' ? v : null
  return n === null ? null : map(n)
}

/** Signed integer cents for a row (negative is money out), or null when the row has no readable amount. Same order of steps as Actual. */
export function parseAmount(row: { amount?: unknown; inflow?: unknown; outflow?: unknown; inOut?: unknown }, o: AmountOptions): number | null {
  let outflow = 0
  let inflow = 0
  let found: boolean
  if (o.splitMode && !o.inOutMode) {
    // an outflow wins; a row never has both
    const out = num(row.outflow, (n) => -Math.abs(n))
    const inn = num(row.inflow, (n) => Math.abs(n))
    outflow = out || 0
    inflow = outflow ? 0 : inn || 0
    found = out !== null || inn !== null
  } else {
    const amount = num(row.amount, (n) => n)
    found = amount !== null
    if ((amount ?? 0) >= 0) inflow = amount ?? 0
    else outflow = amount ?? 0
  }
  if (!found) return null
  if (o.inOutMode) {
    const value = Math.abs(outflow || inflow)
    if (row.inOut === o.outValue) [outflow, inflow] = [-value, 0]
    else [outflow, inflow] = [0, value]
  }
  if (o.flipAmount) [outflow, inflow] = [-Math.abs(inflow), Math.abs(outflow)]
  const multiplier = parseFloat(o.multiplier) || 1
  return amountToInteger((outflow || inflow) * multiplier)
}

export type BuildOptions = AmountOptions & { type: FileType; mapping: Mapping | null; dateFormat: DateFormat | null; importNotes: boolean; cleared: boolean }

/** One file row, ready for the engine, or the reason it cannot be imported. */
export type Built = {
  key: string
  date: string | null
  amount: number | null
  payee: string | null
  notes: string | null
  /** The category as written in the file, and the id it resolved to (matched by exact name, as Actual does). */
  categoryName: string | null
  category: string | null
  imported_id?: string
  imported_payee?: string
  /** What is wrong with it, in plain words. Rows with a problem cannot be imported. */
  problem: string | null
  rawDate: string
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : typeof v === 'number' ? String(v) : null)

export function buildRow(raw: Raw, key: string, o: BuildOptions, categoryIdByName: Map<string, string>): Built {
  const m = o.type === 'csv' ? o.mapping : null
  const get = (field: MappingField, own: string) => (m ? (m[field] === null ? undefined : raw[m[field]]) : raw[own])
  const rawDate = get('date', 'date')
  const date = hasParsedDates(o.type) ? text(rawDate) : o.dateFormat ? parseDate(rawDate, o.dateFormat) : null
  const amount = parseAmount(
    { amount: get('amount', 'amount'), inflow: get('inflow', 'inflow'), outflow: get('outflow', 'outflow'), inOut: get('inOut', 'inOut') },
    // the in/out marker and the two-column layout only exist in CSV files
    { ...o, splitMode: o.type === 'csv' && o.splitMode, inOutMode: o.type === 'csv' && o.inOutMode },
  )
  const categoryName = text(get('category', 'category'))
  return {
    key,
    date,
    amount,
    payee: text(get('payee', 'payee_name')),
    notes: o.importNotes ? text(get('notes', 'notes')) : null,
    categoryName,
    category: (categoryName && categoryIdByName.get(categoryName)) || null,
    imported_id: text(raw.imported_id) ?? undefined,
    imported_payee: text(raw.imported_payee) ?? undefined,
    problem: date === null ? `"${text(rawDate) ?? ''}" is not a date in the chosen format` : amount === null ? 'No amount' : null,
    rawDate: text(rawDate) ?? '',
  }
}

// The one place file text becomes dates and signed cents: checked on every dev load, so a wrong sign or a swapped day and month cannot slip in quietly.
if (import.meta.env.DEV) {
  const eq = (name: string, got: unknown, want: unknown) => console.assert(JSON.stringify(got) === JSON.stringify(want), `import ${name}`, got, want)
  const plain: AmountOptions = { splitMode: false, inOutMode: false, outValue: '', flipAmount: false, multiplier: '' }
  eq('iso date', parseDate('2026-11-03', 'yyyy mm dd'), '2026-11-03')
  eq('us date', parseDate('11/03/2026', 'mm dd yyyy'), '2026-11-03')
  eq('eu date', parseDate('03.11.2026', 'dd mm yyyy'), '2026-11-03')
  eq('eu short', parseDate('3/11/26', 'dd mm yy'), '2026-11-03')
  eq('compact', parseDate('20261103', 'yyyy mm dd'), '2026-11-03')
  eq('named month', parseDate('3 Nov 2026', 'dd mm yyyy'), '2026-11-03')
  eq('day 27 is not a month', parseDate('27/11/2026', 'mm dd yyyy'), null)
  eq('no 30 feb', parseDate('30/02/2026', 'dd mm yyyy'), null)
  eq('unambiguous', fittingDateFormats(['03/11/2026', '27/11/2026']), ['dd mm yyyy'])
  eq('ambiguous keeps both', fittingDateFormats(['03/11/2026']), ['mm dd yyyy', 'dd mm yyyy'])
  eq('negative', parseAmount({ amount: '-12.50' }, plain), -1250)
  eq('decimal comma', parseAmount({ amount: '-1.234,56' }, plain), -123456)
  eq('thousands comma', parseAmount({ amount: '1,234.56' }, plain), 123456)
  eq('brackets', parseAmount({ amount: '(30.00)' }, plain), -3000)
  eq('currency', parseAmount({ amount: '€ 9,99' }, plain), 999)
  eq('empty', parseAmount({ amount: '' }, plain), null)
  eq('flip', parseAmount({ amount: '12.50' }, { ...plain, flipAmount: true }), -1250)
  eq('multiplier', parseAmount({ amount: '-2' }, { ...plain, multiplier: '100' }), -20000)
  eq('debit column', parseAmount({ outflow: '45,10', inflow: '' }, { ...plain, splitMode: true }), -4510)
  eq('credit column', parseAmount({ outflow: '', inflow: '2.000,00' }, { ...plain, splitMode: true }), 200000)
  eq('signed debit column', parseAmount({ outflow: '-45.10', inflow: '' }, { ...plain, splitMode: true }), -4510)
  eq('both empty', parseAmount({ outflow: '', inflow: '' }, { ...plain, splitMode: true }), null)
  eq('marker out', parseAmount({ amount: '20.00', inOut: 'D' }, { ...plain, inOutMode: true, outValue: 'D' }), -2000)
  eq('marker in', parseAmount({ amount: '20.00', inOut: 'C' }, { ...plain, inOutMode: true, outValue: 'D' }), 2000)
  eq('guess split', guessMapping([{ Date: '1/2/26', Description: 'x', Debit: '1', Credit: '' }]), { date: 'Date', amount: null, payee: 'Description', notes: null, category: null, inOut: null, inflow: 'Credit', outflow: 'Debit' })
  eq('guess headerless', guessMapping([{ 0: '2026-11-03', 1: 'Shop', 2: '-4.50' }]), { date: '0', amount: '2', payee: '1', notes: null, category: null, inOut: null, inflow: null, outflow: null })
}
