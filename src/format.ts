import { evalArithmetic } from '@actual-app/core/shared/arithmetic'
import { getCurrency } from '@actual-app/core/shared/currencies'
import * as months from '@actual-app/core/shared/months'
import { amountToInteger, getNumberFormat, integerToCurrency, parseNumberFormat, setNumberFormat } from '@actual-app/core/shared/util'
import type { SyncedPrefs } from '@actual-app/core/types/prefs'

let dateFormat = 'MM/dd/yyyy'
// Set while the experimental currency feature is on and a currency is chosen (Settings).
let currency: { symbol: string; first: boolean; gap: string } | null = null
// Built once per format change: left to itself `integerToCurrency` constructs an Intl.NumberFormat on every call,
// which made formatting the slowest part of rendering a screen full of amounts.
let formatter = getNumberFormat().formatter

/** Called by the prefs query whenever preferences load, so the helpers below follow the budget's settings. */
export function applyFormatPrefs(prefs: SyncedPrefs) {
  setNumberFormat(parseNumberFormat({ format: prefs.numberFormat, hideFraction: prefs.hideFraction }))
  formatter = getNumberFormat().formatter
  dateFormat = prefs.dateFormat || 'MM/dd/yyyy'
  const c = prefs['flags.currency'] === 'true' && prefs.defaultCurrencyCode ? getCurrency(prefs.defaultCurrencyCode) : null
  currency = c?.symbol
    ? { symbol: c.symbol, first: prefs.currencySymbolPosition ? prefs.currencySymbolPosition === 'before' : c.symbolFirst, gap: prefs.currencySpaceBetweenAmountAndSymbol === 'true' ? '\u00a0' : '' }
    : null
}

/**
 * Integer cents to display text in the budget's number format, with a real minus sign: `-123456` > `−1,234.56`.
 * Carries the currency symbol when the budget has one set (`−$1,234.56`).
 * ponytail: always two decimal places; currencies with none or three (JPY, KWD) need the engine's per-currency precision.
 */
export function money(cents: number | null | undefined, opts: { sign?: boolean } = {}) {
  const n = cents || 0 // also folds -0, which would print as "-0.00"
  const digits = integerToCurrency(Math.abs(n), formatter)
  const text = !currency ? digits : currency.first ? currency.symbol + currency.gap + digits : digits + currency.gap + currency.symbol
  return (n < 0 ? '−' : opts.sign && n > 0 ? '+' : '') + text
}

/**
 * Typed text to integer cents. Understands the budget's number format and arithmetic (`12.50*3`, `100/4`).
 * A leading `+`, `*` or `/` applies to `current` (`+10` adds ten to it). A leading `-` is a negative number.
 * Returns `null` when the text is not a number.
 */
export function parseMoney(text: string, current = 0): number | null {
  const t = (currency ? text.replaceAll(currency.symbol, '') : text).trim().replace(/−/g, '-')
  if (!t) return null
  const amount = evalArithmetic(/^[+*/]/.test(t) ? `${current / 100}${t}` : t)
  return amount == null || !Number.isFinite(amount) ? null : amountToInteger(amount)
}

/** `'2026-11-27'` in the budget's date format. */
export const date = (day: string) => months.format(day, dateFormat)
/** `'2026-11-27'` > `27 Nov`, or `Nov 27` when the budget's date format puts the month first. */
export const dateShort = (day: string) => months.format(day, /^d/.test(dateFormat) ? 'd MMM' : 'MMM d')
/** `'2026-11'` > `November`. */
export const monthName = (month: string) => months.format(month, 'MMMM')
/** `'2026-11'` > `Nov`. */
export const monthShort = (month: string) => months.format(month, 'MMM')
/** `'2026-11'` > `November 2026`. */
export const monthYear = (month: string) => months.format(month, 'MMMM yyyy')

export { months }

/**
 * Typed text to `'YYYY-MM-DD'`, reading day, month and year in the order of the budget's date format.
 * Any separator works; a missing year means this year; a two-digit year means 20xx. `null` when it is not a real date.
 */
export function parseDate(text: string): string | null {
  const parts = text.match(/\d+/g)?.map(Number) ?? []
  const order = dateFormat.match(/d+|M+|y+/g)?.map((t) => t[0]) ?? ['M', 'd', 'y']
  if (parts.length < 2 || parts.length > 3) return null
  const fields = parts.length === 3 ? order : order.filter((f) => f !== 'y')
  const get = (f: string) => parts[fields.indexOf(f)]
  const y = get('y') ?? Number(months.currentYear())
  const day = `${String(y < 100 ? 2000 + y : y).padStart(4, '0')}-${String(get('M')).padStart(2, '0')}-${String(get('d')).padStart(2, '0')}`
  // a real calendar day survives a round trip (rejects 31 Feb, month 13)
  return months.isValidYearMonthDay(day) && months.dayFromDate(day) === day ? day : null
}
