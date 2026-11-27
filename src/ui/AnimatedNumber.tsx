import { useEffect, useRef } from 'react'
import { money } from '../format'
import { reducedMotion } from './motion'

type Props = { /** Integer cents (or any number, with your own `format`). */ value: number; format?: (n: number) => string; /** Count-up length in ms. */ duration?: number; /** Where the very first count starts. Defaults to 0. */ from?: number; className?: string }

/** A number that counts to its new value whenever it changes. */
export function AnimatedNumber({ value, format = money, duration = 700, from = 0, className }: Props) {
  const el = useRef<HTMLSpanElement>(null)
  const shown = useRef(from)

  useEffect(() => {
    const node = el.current!
    const start = shown.current
    if (reducedMotion() || start === value) {
      shown.current = value
      node.textContent = format(value)
      return
    }
    const t0 = performance.now()
    let raf = requestAnimationFrame(function step(t) {
      const p = Math.min(1, (t - t0) / duration)
      shown.current = Math.round(start + (value - start) * (1 - (1 - p) ** 4))
      node.textContent = format(shown.current)
      if (p < 1) raf = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(raf)
  }, [value, format, duration])

  // React renders a constant child and never touches it again; the effect owns the text.
  return <span ref={el} data-money={format === money ? '' : undefined} className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>{format(from)}</span>
}
