import { useSyncExternalStore } from 'react'

/** Whether a media query matches, live. Layout belongs in CSS; this is for the few places where a phone gets a different component. */
export function useMedia(query: string) {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(query)
      media.addEventListener('change', changed)
      return () => media.removeEventListener('change', changed)
    },
    () => matchMedia(query).matches,
  )
}

/** The phone layout: bottom tab bar, one column. Matches the `max-width: 700px` blocks in the stylesheets. */
export const usePhone = () => useMedia('(max-width: 700px)')
