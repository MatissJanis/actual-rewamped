import { useEffect, useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { CSSProperties } from 'react'

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Read a design token (`'--spring'`) for use in the Web Animations API. */
export const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

/** Inline style that dresses a `Card` (or anything using --c1/--c2/--c3) in gradient palette 1-8. */
export const cardVars = (n: number) =>
  ({ '--c1': `var(--card-${n}-c1)`, '--c2': `var(--card-${n}-c2)`, '--c3': `var(--card-${n}-c3)` }) as CSSProperties
/** The accent colour that matches card palette 1-8. */
export const cardAccent = (n: number) => `var(--card-${n}-accent)`
/** Category group colour by position (cycles through 8). */
export const groupColor = (index: number) => `var(--group-${(index % 8) + 1})`

/** How the next view transition should move: `nav` (screen change) or `next` / `prev` (sliding sideways). */
export function setDirection(dir: 'nav' | 'next' | 'prev') {
  document.documentElement.dataset.dir = dir
}

/** Run a state change inside a view transition, so named elements morph. Falls back to a plain update. */
export function morph(update: () => void) {
  if (reducedMotion() || !document.startViewTransition) return update()
  document.startViewTransition(() => flushSync(update))
}

/** Returns a ref; the element gives a springy bump whenever `value` changes (not on first render). */
export function useBump<T extends HTMLElement>(value: unknown) {
  const ref = useRef<T>(null)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) return void (first.current = false)
    if (reducedMotion()) return
    ref.current?.animate([{ scale: 1.18 }, { scale: 1 }], { duration: 500, easing: token('--spring') })
  }, [value])
  return ref
}

/** Tint the chrome with `color` (a CSS colour, e.g. `cardAccent(account.color)`) while the calling screen is mounted, instead of the section's accent. */
export function useAccent(color: string | undefined) {
  useLayoutEffect(() => {
    if (!color) return
    const root = document.documentElement
    root.style.setProperty('--accent', color)
    return () => void root.style.removeProperty('--accent')
  }, [color])
}
