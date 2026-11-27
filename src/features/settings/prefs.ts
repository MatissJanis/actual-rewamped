import type { SyncedPrefs } from '@actual-app/core/types/prefs'
import { mutate } from '../../data'

/** Save one synced preference of the open budget. */
export const setPref = (id: keyof SyncedPrefs, value: string) => mutate('preferences/save', { id, value })
