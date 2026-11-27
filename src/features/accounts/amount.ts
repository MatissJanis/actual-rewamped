import { money, parseMoney } from '../../format'

/**
 * Typed text to signed cents. A number with no sign keeps the direction the amount already has
 * (a new or zero amount is money out); a leading `+` is money in, a leading `-` money out.
 * Arithmetic works (`12.50*3`), and a leading `*` or `/` applies to the current amount. `null` when it is not a number.
 */
export function parseAmount(text: string, current: number, fallbackSign: 1 | -1 = -1): number | null {
  const t = text.trim().replace(/−/g, '-')
  if (!t) return 0
  const n = parseMoney(t.replace(/^\+/, ''), Math.abs(current))
  if (n === null) return null
  if (t.startsWith('+')) return Math.abs(n)
  if (t.startsWith('-')) return n
  return (current > 0 ? 1 : current < 0 ? -1 : fallbackSign) * Math.abs(n)
}

/** What the amount editor starts with: the sign is always spelled out, so "no sign keeps the direction" is visible. */
export const amountText = (cents: number) => (cents === 0 ? '' : cents > 0 ? `+${money(cents)}` : money(cents).replace('−', '-'))

// The one place a typed amount becomes cents: checked on every dev load, so a wrong sign cannot slip in quietly.
if (import.meta.env.DEV) {
  const cases: [string, number, 1 | -1, number | null][] = [
    ['12.50', 0, -1, -1250], // new amount: money out
    ['+12.50', 0, -1, 1250],
    ['-12.50', 500, -1, -1250],
    ['70', -5814, -1, -7000], // keeps the direction it had
    ['70', 5814, -1, 7000],
    ['10', 0, 1, 1000], // a line of a deposit split
    ['5*3', -100, -1, -1500],
    ['*2', -150, -1, -300],
    ['', -150, -1, 0],
    ['abc', -150, -1, null],
  ]
  for (const [text, current, sign, want] of cases) console.assert(parseAmount(text, current, sign) === want, `parseAmount(${text}, ${current})`, parseAmount(text, current, sign))
}
