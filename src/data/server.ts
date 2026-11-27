import { useQuery } from '@tanstack/react-query'
import { send } from '../engine'
import { queryClient } from './client'

// Only the server's address is kept here. The session token and encryption keys stay in the engine's own storage.
const URL_KEY = 'serverUrl'

// An OpenID sign-in comes back as /openid-cb?token=...: take the token out of the address bar before the router
// (or anything else) can see it. This module loads before the router is created.
let returnedToken: string | null = null
if (location.pathname === '/openid-cb') {
  returnedToken = new URLSearchParams(location.search).get('token')
  history.replaceState(null, '', '/')
}

let restored: Promise<void> | undefined
/** Re-applies the saved server address after a page load (the browser engine starts without one). Safe to call often. */
export const restoreServer = () =>
  (restored ??= (async () => {
    const url = localStorage.getItem(URL_KEY)
    if (url) await send('set-server-url', { url, validate: false })
    if (url && returnedToken) await send('subscribe-set-token', { token: returnedToken })
    returnedToken = null
  })())

export type LoginMethod = { method: string; displayName: string; active: boolean }
export type ServerUser = { userId: string | null; userName: string | null; displayName: string | null; permission: string; loginMethod: string | null }
export type Server = {
  url: string | null
  /**
   * none: no server set. unreachable: set, but it did not answer (down, wrong address, or it refuses this site).
   * setup: reachable, no password created yet. signed-out / signed-in: reachable.
   */
  status: 'none' | 'unreachable' | 'setup' | 'signed-out' | 'signed-in'
  user: ServerUser | null
  loginMethods: LoginMethod[]
  /** The server runs with OpenID multi-user support. */
  multiuser: boolean
}

const NONE: Server = { url: null, status: 'none', user: null, loginMethods: [], multiuser: false }

async function fetchServer(): Promise<Server> {
  await restoreServer()
  const url = await send('get-server-url')
  if (!url) return NONE
  const [boot, user] = await Promise.all([send('subscribe-needs-bootstrap'), send('subscribe-get-user')])
  if ('error' in boot) return { ...NONE, url, status: 'unreachable' }
  const base = { url, loginMethods: boot.availableLoginMethods ?? [], multiuser: !!boot.multiuser }
  if (!boot.bootstrapped) return { ...base, status: 'setup', user: null }
  if (user && 'offline' in user && user.offline) return { ...base, status: 'unreachable', user: null }
  if (!user || !('userName' in user) || user.tokenExpired) return { ...base, status: 'signed-out', user: null }
  return { ...base, status: 'signed-in', user: { userId: user.userId, userName: user.userName, displayName: user.displayName, permission: user.permission, loginMethod: user.loginMethod } }
}

/** The sync server this browser is connected to, and who is signed in. */
export const useServer = () => useQuery({ queryKey: ['server'], queryFn: fetchServer })

/** Thrown by the actions below; `reason` is the engine's code (`network-failure`, `invalid-password`, ...). */
export class ServerError extends Error {
  reason: string
  constructor(reason: string) {
    super(reason)
    this.reason = reason
  }
}

function check(res: unknown) {
  if (res && typeof res === 'object' && 'error' in res && res.error) throw new ServerError(String(res.error))
}
const refresh = () => queryClient.invalidateQueries()

/** Point the app at a sync server. The engine checks that it answers first. */
export async function connectServer(url: string) {
  const clean = url.trim().replace(/\/+$/, '')
  check(await send('set-server-url', { url: clean }))
  localStorage.setItem(URL_KEY, clean)
  await refresh()
}

/** Stop using a server: signs out and forgets the address. Budgets already in this browser stay. */
export async function disconnectServer() {
  await send('subscribe-sign-out')
  // the engine's own type wants a string, but null is how its handler clears the server
  await send('set-server-url', { url: null as unknown as string })
  localStorage.removeItem(URL_KEY)
  await refresh()
}

/** First-time setup of a fresh server: create its password, then sign in with it. */
export async function createServerPassword(password: string) {
  check(await send('subscribe-bootstrap', { password }))
  await signIn(password)
}

export async function signIn(password: string) {
  check(await send('subscribe-sign-in', { password, loginMethod: 'password' }))
  await refresh()
}

/** Leaves the page for the identity provider; it returns to /openid-cb. */
export async function signInWithOpenId() {
  const res = await send('subscribe-sign-in', { returnUrl: location.origin, loginMethod: 'openid' })
  check(res)
  if ('redirectUrl' in res && res.redirectUrl) location.href = res.redirectUrl
  else throw new ServerError('internal')
}

export async function signOut() {
  await send('subscribe-sign-out')
  await refresh()
}

export async function changePassword(currentPassword: string, password: string) {
  check(await send('subscribe-change-password', { currentPassword, password }))
}
