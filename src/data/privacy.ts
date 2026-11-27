import { useLayoutEffect } from 'react'
import type { SyncedPrefs } from '@actual-app/core/types/prefs'
import { mutate, queryClient } from './client'
import { usePrefs } from './queries'

/**
 * Privacy mode (hide amounts). `[on, toggle]`. Stored as Actual's synced pref `isPrivacyEnabled`.
 * While on, `<html data-privacy>` is set and base.css blurs every element marked `data-money` (hover reveals it).
 * Anything that renders an amount should carry `data-money`; the kit's own money primitives already do.
 */
export function usePrivacy(): [boolean, () => Promise<unknown>] {
  const on = usePrefs().data?.isPrivacyEnabled === 'true'
  return [
    on,
    () => {
      // Blur (or reveal) at once, ahead of React; the refetch that follows every write confirms it, or puts it back if saving failed.
      document.documentElement.toggleAttribute('data-privacy', !on)
      queryClient.setQueryData<SyncedPrefs>(['prefs'], (prefs) => prefs && { ...prefs, isPrivacyEnabled: String(!on) })
      return mutate('preferences/save', { id: 'isPrivacyEnabled', value: String(!on) })
    },
  ]
}

/** Keeps `<html data-privacy>` in step with the pref. Mounted once, by the shell. */
export function usePrivacyAttribute() {
  const [on] = usePrivacy()
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-privacy', on)
    return () => document.documentElement.removeAttribute('data-privacy')
  }, [on])
}
