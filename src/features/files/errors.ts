// The engine reports failures as short codes. These turn them into sentences a person can act on.

const reasonOf = (e: unknown) => (e && typeof e === 'object' && 'reason' in e ? String(e.reason) : e instanceof Error ? e.message : String(e))

/** Why talking to a sync server failed. */
export function serverProblem(e: unknown, url?: string | null): string {
  const reason = reasonOf(e)
  switch (reason) {
    case 'network-failure':
    case 'network':
      if (url && location.protocol === 'https:' && url.startsWith('http://'))
        return 'This page is loaded over https, and browsers do not let it talk to an http server. Use the https address of your server.'
      return `No answer from the server. Either the address is wrong or the server is down, or the server is up but refuses requests from this site (${location.origin}). A browser only lets this app talk to a server that allows this address (its cross-origin setting). Open the server address in a new tab: if it loads there, the server is fine and needs to allow this site.`
    case 'get-server-failure':
      return 'That does not look like a web address. It should read like https://actual.example.com.'
    case 'parse-failure':
      return 'Something answered at that address, but it is not an Actual server.'
    case 'invalid-password':
      return 'That password is not right.'
    case 'invalid-header':
      return 'The server did not accept the sign-in. It may expect a different sign-in method.'
    case 'password-match':
      return 'The two passwords are not the same.'
    case 'already-bootstrapped':
      return 'This server already has a password. Sign in with it.'
    case 'not-logged-in':
    case 'unauthorized':
    case 'token-expired':
      return 'You are signed out of the server. Sign in again.'
    case 'no-server':
      return 'No server is set up.'
    case 'internal':
      return 'The server ran into an error. Check its logs and try again.'
    default:
      return `The server said no (${reason}).`
  }
}

/** Why a file operation (download, upload, import, encryption) failed. */
export function fileProblem(e: unknown): string {
  const reason = reasonOf(e)
  switch (reason) {
    case 'decrypt-failure':
      return 'This budget is encrypted and that key does not open it.'
    case 'encrypt-failure':
      return 'The budget could not be encrypted before upload. Check its encryption key in Settings.'
    case 'old-key-style':
      return 'This file uses an old kind of encryption key. Open it in a current Actual app and create a new key there.'
    case 'file-exists':
      return 'A budget with this id is already in this browser. Open that one, or delete it first.'
    case 'out-of-sync-migrations':
    case 'out-of-sync-data':
      return 'This budget was made by a newer version of Actual than this app understands.'
    case 'budget-not-found':
      return 'That budget is no longer in this browser.'
    case 'opening-budget':
    case 'loading-budget':
      return 'The budget file could not be opened. It may be damaged.'
    case 'not-ynab4':
      return 'That is not a YNAB4 export. Pick the zip of your YNAB4 budget folder.'
    case 'not-ynab5':
      return 'That is not a nYNAB export. Pick the json file exported from YNAB.'
    case 'not-zip-file':
    case 'invalid-zip-file':
    case 'invalid-meta-file':
      return 'That is not an Actual export. Pick the zip that "Export" produced.'
    case 'zip-too-large':
      return 'That file is too large to import.'
    case 'download-failure':
      return 'The download from the server failed. Check the connection and try again.'
    case 'upload-failure':
    case 'network':
    case 'network-failure':
      return 'The server could not be reached. Check the connection and try again.'
    case 'unauthorized':
      return 'You are signed out of the server. Sign in and try again.'
    case 'file-has-new-key':
      return 'The encryption key was changed from another device. Enter the new key first.'
    case 'delete-failed':
      return 'The budget could not be deleted from this browser.'
    case 'export-failed':
      return 'The export could not be created.'
    default:
      return `That did not work (${reason}).`
  }
}
