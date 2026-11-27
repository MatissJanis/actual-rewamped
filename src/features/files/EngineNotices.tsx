import { useEffect, useRef } from 'react'
import { isUndoing, mutate } from '../../data'
import { listen } from '../../engine'
import { dismissNotice, notify, useGo } from '../../ui'

/** Turns engine events that need more than a toast into persistent notices. Mounted once, by the shell. */
export function EngineNotices() {
  const navigate = useGo()
  const latest = useRef(navigate)
  useEffect(() => void (latest.current = navigate))
  useEffect(() => {
    const go = (to: string) => latest.current(to)
    const stops = [
      listen('server-error', () => !isUndoing() && notify({ id: 'server-error', tone: 'error', title: 'Something went wrong', message: 'The engine hit an internal error. Your data is safe, but the last action may not have gone through. Reloading usually clears it.', action: { label: 'Reload', run: () => location.reload() } })),
      listen('orphaned-payees', ({ orphanedIds }) =>
        notify({ id: 'orphaned-payees', tone: 'warning', title: orphanedIds.length === 1 ? 'A payee is no longer used' : `${orphanedIds.length} payees are no longer used`, message: 'After that change no transaction uses them any more. Review them to merge or delete what you do not need.', action: { label: 'Review payees', run: () => go('/payees') } }),
      ),
      listen('schedules-offline', () =>
        notify({ id: 'schedules-offline', tone: 'warning', title: 'Scheduled transactions were not posted', message: 'The server could not be reached, so schedules that are due were held back to avoid duplicates on your other devices. Post them now if this is the only device in use.', action: { label: 'Post now', run: () => mutate('schedule/force-run-service') } }),
      ),
      listen('api-fetch-redirected', () => notify({ id: 'redirected', tone: 'warning', title: 'The server wants you to sign in again', message: 'A request was redirected, usually by a login page in front of your server. Reload to go through it.', action: { label: 'Reload', run: () => location.reload() } })),
      listen('fallback-write-error', () => notify({ id: 'one-tab', tone: 'error', title: 'Changes are not being saved', message: 'This browser can only run the app in one tab at a time, and another tab has it open. Close this tab and keep working in the other one.' })),
      listen('indexeddb-quota-error', () => notify({ id: 'quota', tone: 'error', title: 'This browser is out of storage', message: 'The browser refused to store more data, so recent edits may not be saved. Free up space, then export your budget to be safe.', action: { label: 'Open settings', run: () => go('/settings#data') } })),
      listen('sync-event', (e) => {
        if (e.type === 'deferred-messages') notify({ id: 'deferred', title: 'Update available', message: 'Some synced changes were made with a newer version of Actual. They will show up here once this app is updated.' })
        if (e.type === 'dropped-messages') notify({ id: 'dropped', tone: 'warning', title: 'Some changes could not be applied', message: 'Changes made on another device could not be applied here, so your devices may show different values.' })
      }),
    ]
    return () => {
      stops.forEach((stop) => stop())
      ;['server-error', 'orphaned-payees', 'schedules-offline', 'redirected', 'deferred', 'dropped'].forEach(dismissNotice)
    }
    // listeners are set up once per open budget
  }, [])
  return null
}
