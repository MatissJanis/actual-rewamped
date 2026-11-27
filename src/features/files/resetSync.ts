import { resetSync } from '../../data'
import { confirm, toast } from '../../ui'

/** Reset sync, after a clear warning about what other devices lose. Resolves false when cancelled. */
export async function confirmResetSync() {
  const ok = await confirm({
    title: 'Reset sync?',
    body: "This browser's copy becomes the version on the server. Every other device has to download the budget again, and changes they have not synced yet are lost.",
    confirmLabel: 'Reset sync',
    danger: true,
  })
  if (!ok) return false
  await resetSync()
  toast('Sync was reset. This copy is now on the server.')
  return true
}
