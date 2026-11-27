import type { Server, SyncState } from '../../data'

export type SyncActionId = 'sync' | 'upload' | 'reset' | 'repair' | 'revert' | 'enter-key' | 'encryption' | 'server' | 'reload'
export type SyncAction = { id: SyncActionId; label: string }
export type SyncStatus = {
  kind: 'local' | 'syncing' | 'synced' | 'offline' | 'signed-out' | 'error'
  /** The few words on the chip. */
  label: string
  /** Heading and explanation in the chip's popover. */
  title: string
  text: string
  /** Ways forward, most recommended first. */
  actions: SyncAction[]
  /** Serious enough to also raise a persistent notice. */
  notice?: boolean
}

const DEMO = '_demo-budget'
const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

// The engine's sync error codes, in plain words, each with the recovery the official client offers.
function problem(subtype: string, missingKey: boolean): Pick<SyncStatus, 'title' | 'text' | 'actions'> {
  switch (subtype) {
    case 'out-of-sync':
      return { title: 'Your data is out of sync', text: 'This browser and the server disagree about what changed. Repairing usually fixes it. If it does not, reset sync to make this copy the one on the server.', actions: [{ id: 'repair', label: 'Repair' }, { id: 'reset', label: 'Reset sync' }] }
    case 'file-old-version':
      return { title: 'The sync format was updated', text: 'The server copy uses an older format. Reset sync to upload this copy in the new format; other devices will download it again.', actions: [{ id: 'reset', label: 'Reset sync' }] }
    case 'file-key-mismatch':
      return { title: 'The encryption key needs to be reset', text: 'The key registered on the server does not match this budget. Create the key again to continue syncing.', actions: [{ id: 'encryption', label: 'Reset key' }] }
    case 'file-not-found':
      return { title: 'This budget is not on the server', text: 'The server does not know this file. Upload it to sync it between devices and keep a copy off this one.', actions: [{ id: 'upload', label: 'Upload to server' }] }
    case 'file-needs-upload':
      return { title: 'The budget needs to be uploaded again', text: 'Something went wrong when this file was first put on the server. Uploading it again fixes that.', actions: [{ id: 'reset', label: 'Upload again' }] }
    case 'file-has-reset':
    case 'file-has-new-key':
      return { title: 'Sync was reset from another device', text: 'The server now holds a different version of this budget. Revert to download that version (changes made here since the last sync are lost), or upload this copy to make it the version everyone gets.', actions: [{ id: 'revert', label: 'Revert to server version' }, { id: 'reset', label: 'Upload this copy' }] }
    case 'encrypt-failure':
    case 'decrypt-failure':
      return missingKey
        ? { title: 'The encryption key is missing', text: 'This budget is encrypted and this browser does not have its key yet. Enter the encryption password to sync.', actions: [{ id: 'enter-key', label: 'Enter password' }] }
        : { title: 'Encryption failed', text: 'The key is here but the data could not be encrypted or read. Create a new key to reset the encrypted copy on the server.', actions: [{ id: 'encryption', label: 'Reset key' }] }
    case 'invalid-schema':
      return { title: 'Update needed', text: 'Changes from the server could not be applied, most likely because they were made with a newer version of Actual. Reload to get the latest app.', actions: [{ id: 'reload', label: 'Reload' }] }
    case 'apply-failure':
      return { title: 'A change could not be saved', text: 'A synced change could not be applied to the database. Please report this to the Actual project if it keeps happening.', actions: [{ id: 'sync', label: 'Try again' }] }
    case 'clock-drift':
      return { title: 'The clock on this device is off', text: 'Syncing failed because this device and the server disagree about the time. Check the date and time settings, then try again.', actions: [{ id: 'sync', label: 'Try again' }] }
    default:
      return { title: 'Syncing ran into a problem', text: `The server did not accept the last sync (${subtype}). Check that it is reachable and try again.`, actions: [{ id: 'sync', label: 'Try again' }] }
  }
}

/** One description of where the open budget stands with the server, for the chip, its popover and notices. */
export function describeSync(file: { id?: string; cloudFileId?: string } | null | undefined, server: Server | undefined, sync: SyncState): SyncStatus {
  const local = (title: string, text: string, actions: SyncAction[] = []): SyncStatus => ({ kind: 'local', label: 'Saved on this device', title, text, actions })
  if (file?.id === DEMO) return local('The demo budget stays here', 'Sample data is never synced. Everything you try is saved in this browser only.')
  if (!server || server.status === 'none')
    return local('Saved in this browser', 'No sync server is set up, so this budget lives only here. Export it now and then, or connect a server to sync between devices.', [{ id: 'server', label: 'Set up a server' }])
  const onServer = !!file?.cloudFileId

  if (server.status === 'unreachable')
    return { kind: 'offline', label: 'Offline', title: 'The server is not reachable', text: onServer ? 'Keep working: changes are saved in this browser and sync as soon as the server answers again.' : 'This budget is saved in this browser. The sync server did not answer.', actions: [{ id: 'sync', label: 'Try again' }, { id: 'server', label: 'Server settings' }] }
  if (server.status !== 'signed-in' || sync.phase === 'unauthorized' || (sync.phase === 'error' && sync.subtype === 'token-expired'))
    return { kind: 'signed-out', label: 'Signed out', title: 'Sign in to sync', text: onServer ? 'You are signed out of the server. Changes are saved in this browser and will sync after you sign in.' : 'Sign in to the server to upload this budget.', actions: [{ id: 'server', label: 'Sign in' }] }
  if (!onServer)
    return { kind: 'local', label: 'Local only', title: 'This budget is not on the server', text: 'It is saved in this browser only. Upload it to sync between devices and keep a copy off this one.', actions: [{ id: 'upload', label: 'Upload to server' }] }

  if (sync.phase === 'error') {
    if (sync.subtype === 'network')
      return { kind: 'offline', label: 'Offline', title: 'Working offline', text: 'The server could not be reached. Changes are saved in this browser and sync when the connection is back.', actions: [{ id: 'sync', label: 'Try again' }] }
    return { kind: 'error', label: 'Sync problem', notice: true, ...problem(sync.subtype ?? 'unknown', !!sync.missingKey) }
  }
  if (sync.phase === 'syncing' || sync.phase === 'idle') return { kind: 'syncing', label: 'Syncing', title: 'Syncing', text: 'Sending your changes and fetching new ones.', actions: [] }
  return { kind: 'synced', label: 'Synced', title: 'Everything is synced', text: `Changes sync on their own a moment after you make them${sync.at ? `. Last synced at ${time(sync.at)}` : ''}.`, actions: [{ id: 'sync', label: 'Sync now' }] }
}
