import { useLayoutEffect, useRef, useState } from 'react'

/** Measure an element; charts draw in real pixels so text never scales. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const w = Math.round(el.clientWidth)
      const h = Math.round(el.clientHeight)
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

/** Round axis values (1, 2, 2.5, 5 x 10^n) covering `lo`..`hi`. */
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  if (hi === lo) hi = lo + 1
  const raw = (hi - lo) / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!
  const ticks = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) ticks.push(Math.round(v) || 0)
  return ticks
}

/** The prototype's curve: horizontal-tangent beziers through every point. Breaks at gaps (`null`). */
export function smooth(points: ([number, number] | null)[]): string {
  let d = ''
  let prev: [number, number] | null = null
  for (const p of points) {
    if (!p) {
      prev = null
      continue
    }
    if (!prev) d += `M${p[0]},${p[1]}`
    else {
      const xm = (prev[0] + p[0]) / 2
      d += ` C${xm},${prev[1]} ${xm},${p[1]} ${p[0]},${p[1]}`
    }
    prev = p
  }
  return d
}

const compactFormat = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })
/** Integer cents as a short axis label: `123456` > `1.2K`. */
export const compact = (cents: number) => compactFormat.format(cents / 100).replace('-', '−')

// The smallest checks that fail if the scale or the curve break.
if (import.meta.env.DEV) {
  console.assert(niceTicks(0, 100).join() === '0,25,50,75,100', 'niceTicks')
  console.assert(smooth([[0, 0], null, [2, 2], [4, 0]]) === 'M0,0M2,2 C3,2 3,0 4,0', 'smooth')
}
