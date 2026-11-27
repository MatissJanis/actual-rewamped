/**
 * How well `needle` matches `hay` (both lower case). 0 is no match; higher is better:
 * whole-text prefix > start of a word > anywhere > letters in order with small gaps (only when `loose`).
 */
export function score(needle: string, hay: string, loose = true): number {
  if (!needle) return 1
  const at = hay.indexOf(needle)
  if (at === 0) return 100 - Math.min(hay.length - needle.length, 30) * 0.5
  if (at > 0) return (/[^a-z0-9]/.test(hay[at - 1]) ? 80 : 60) - Math.min(at, 30) * 0.3
  const words = needle.split(/\s+/).filter(Boolean)
  if (words.length > 1) {
    // every word has to be there, in any order
    let total = 0
    for (const w of words) {
      const s = score(w, hay, loose)
      if (!s) return 0
      total += s
    }
    return (total / words.length) * 0.85
  }
  if (!loose) return 0
  // letters in order; loose matches with wide gaps are noise, so they are dropped
  let from = 0
  let last = -1
  let gaps = 0
  for (const ch of needle) {
    from = hay.indexOf(ch, from)
    if (from < 0) return 0
    if (last >= 0) gaps += from - last - 1
    last = from++
  }
  return gaps > needle.length ? 0 : Math.max(1, 40 - gaps * 3)
}

if (import.meta.env.DEV) {
  // the one check: ranking order holds
  const order = [score('gro', 'groceries'), score('gro', 'big groceries'), score('gro', 'allegro'), score('grc', 'groceries')]
  console.assert(order.every((s, i) => s > (order[i + 1] ?? 0)) && !score('xyz', 'groceries') && score('fund eme', 'emergency fund') > 0, 'command fuzzy score order', order)
}
