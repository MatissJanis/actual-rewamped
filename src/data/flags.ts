import type { FeatureFlag } from '@actual-app/core/types/prefs'
import { usePrefs } from './queries'

export type { FeatureFlag }

/** Whether an experimental feature is switched on for this budget (Settings, Experimental). Stored as the synced pref `flags.<name>`, like Actual. */
export const useFeatureFlag = (name: FeatureFlag) => usePrefs().data?.[`flags.${name}`] === 'true'
