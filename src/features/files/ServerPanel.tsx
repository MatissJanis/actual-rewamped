import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { changePassword, connectServer, createServerPassword, disconnectServer, signIn, signInWithOpenId, signOut, useServer } from '../../data'
import { Button, Icon, Menu, MenuItem, MenuTrigger, Popover, PopoverTrigger, Skeleton, TextField, confirm, toast } from '../../ui'
import styles from './ServerPanel.module.css'
import { serverProblem } from './errors'

const host = (url: string) => url.replace(/^https?:\/\//, '')
// "actual.example.com" means https; a bare local address means http
const withScheme = (u: string) => (/^https?:\/\//.test(u) ? u : `${/^(localhost|127\.|10\.|192\.168\.)/.test(u) ? 'http' : 'https'}://${u}`)

/** Runs an async action for a form: tracks busy, and turns a failure into a sentence. */
function useAction(url?: string | null) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = (name: string, job: () => Promise<unknown>) => {
    setBusy(name)
    setError(null)
    return job()
      .then(() => true)
      .catch((e: unknown) => (setError(serverProblem(e, url)), false))
      .finally(() => setBusy(null))
  }
  return { busy, error, setError, run }
}

function Problem({ children }: { children: ReactNode }) {
  return <p className={styles.problem} role="alert"><Icon name="warn" size={16} /><span>{children}</span></p>
}

function ConnectForm({ initial, onCancel }: { initial?: string; onCancel?: () => void }) {
  const [url, setUrl] = useState(initial ?? '')
  const { busy, error, run } = useAction(withScheme(url.trim()))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run('connect', () => connectServer(withScheme(url.trim()))).then((ok) => ok && onCancel?.())
  }
  return (
    <form onSubmit={submit} className={styles.form}>
      <div className={styles.line}>
        <TextField aria-label="Server address" placeholder="https://actual.example.com" value={url} onChange={setUrl} autoFocus={!!onCancel} className={styles.grow} inputMode="url" autoComplete="url" />
        <Button type="submit" variant="accent" isPending={busy === 'connect'} isDisabled={!url.trim()}>Connect</Button>
        {onCancel && <Button variant="quiet" onPress={onCancel}>Cancel</Button>}
      </div>
      {error && <Problem>{error}{' '}<a href={withScheme(url.trim())} target="_blank" rel="noreferrer">Open the server in a new tab</a></Problem>}
      <p className={styles.note}>
        This app runs entirely in your browser at {location.origin}. A sync server must allow requests from this address, which the official app never needs because it is served by the server itself.
      </p>
    </form>
  )
}

function PasswordForm({ mode, url, openId }: { mode: 'setup' | 'sign-in'; url: string; openId: boolean }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const { busy, error, setError, run } = useAction(url)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (mode === 'setup' && password !== again) return setError(serverProblem('password-match'))
    void run('password', () => (mode === 'setup' ? createServerPassword(password) : signIn(password)))
  }
  return (
    <form onSubmit={submit} className={styles.form}>
      <div className={styles.line}>
        <TextField aria-label={mode === 'setup' ? 'New server password' : 'Server password'} placeholder={mode === 'setup' ? 'Choose a password' : 'Password'} type="password" autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} value={password} onChange={setPassword} className={styles.grow} />
        {mode === 'setup' && <TextField aria-label="Repeat the password" placeholder="Repeat it" type="password" autoComplete="new-password" value={again} onChange={setAgain} className={styles.grow} />}
        <Button type="submit" variant="accent" isPending={busy === 'password'} isDisabled={!password || busy === 'openid'}>{mode === 'setup' ? 'Create password' : 'Sign in'}</Button>
        {openId && <Button isPending={busy === 'openid'} isDisabled={busy === 'password'} onPress={() => void run('openid', signInWithOpenId)}><Icon name="key" />Sign in with OpenID</Button>}
      </div>
      {error && <Problem>{error}</Problem>}
    </form>
  )
}

function ChangePassword() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const { busy, error, setError, run } = useAction()
  return (
    <PopoverTrigger>
      <Button>Change password</Button>
      <Popover aria-label="Change server password" placement="bottom end">
        {(close) => (
          <form
            className={styles.popForm}
            onSubmit={(e) => {
              e.preventDefault()
              if (next !== again) return setError(serverProblem('password-match'))
              void run('change', () => changePassword(current, next)).then((ok) => {
                if (!ok) return
                toast('Server password changed')
                close()
              })
            }}
          >
            <TextField label="Current password" type="password" autoComplete="current-password" value={current} onChange={setCurrent} autoFocus />
            <TextField label="New password" type="password" autoComplete="new-password" value={next} onChange={setNext} />
            <TextField label="Repeat new password" type="password" autoComplete="new-password" value={again} onChange={setAgain} />
            {error && <Problem>{error}</Problem>}
            <Button type="submit" variant="accent" isPending={busy === 'change'} isDisabled={!current || !next}>Change password</Button>
          </form>
        )}
      </Popover>
    </PopoverTrigger>
  )
}

/**
 * Everything about the sync server in one block: connect, first-time password, sign in (password or OpenID),
 * who is signed in, sign out, change password, change or drop the server. Used by the budget picker and by Settings.
 */
export function ServerPanel() {
  const { data: server, refetch, isFetching } = useServer()
  const [editing, setEditing] = useState(false)
  if (!server) return <Skeleton height={56} />

  async function stopUsing() {
    const ok = await confirm({
      title: 'Stop using this server?',
      body: 'You will be signed out and this browser forgets the server. Budgets already in this browser stay here, and nothing is deleted from the server.',
      confirmLabel: 'Stop using server',
    })
    if (ok) await disconnectServer().catch((e: unknown) => toast(serverProblem(e), { tone: 'error' }))
  }

  if (server.status === 'none' || !server.url) {
    return (
      <div className={styles.panel}>
        <p className={styles.lead}>Your budgets live in this browser only. Connect an Actual sync server to keep a copy off this device and use the same budget everywhere.</p>
        <ConnectForm />
      </div>
    )
  }

  const openId = server.loginMethods.some((m) => m.method === 'openid' && m.active)
  const menu = (
    <MenuTrigger>
      <Button iconOnly aria-label="Server options"><Icon name="more" /></Button>
      <Menu placement="bottom end">
        <MenuItem icon="edit" onAction={() => setEditing(true)}>Use a different server</MenuItem>
        <MenuItem icon="exit" danger onAction={() => void stopUsing()}>Stop using a server</MenuItem>
      </Menu>
    </MenuTrigger>
  )
  const status = { unreachable: 'Not reachable', setup: 'New server', 'signed-out': 'Signed out', 'signed-in': server.user?.displayName || server.user?.userName || 'Signed in' }[server.status]

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <span className={styles.tile} data-state={server.status}><Icon name="cloud" size={20} /></span>
        <div className={styles.who}>
          <b>{status}</b>
          <span title={server.url}>{host(server.url)}{server.status === 'signed-in' && server.user?.permission === 'ADMIN' && server.multiuser ? ' · Server admin' : ''}</span>
        </div>
        {server.status === 'signed-in' && (
          <>
            {server.user?.loginMethod !== 'openid' && <ChangePassword />}
            <Button onPress={() => void signOut().catch((e: unknown) => toast(serverProblem(e), { tone: 'error' }))}>Sign out</Button>
          </>
        )}
        {server.status === 'unreachable' && <Button isPending={isFetching} onPress={() => void refetch()}><Icon name="sync" />Try again</Button>}
        {menu}
      </div>
      {editing ? (
        <ConnectForm initial={server.url} onCancel={() => setEditing(false)} />
      ) : server.status === 'unreachable' ? (
        <Problem>{serverProblem('network-failure', server.url)}{' '}<a href={server.url} target="_blank" rel="noreferrer">Open the server in a new tab</a></Problem>
      ) : server.status === 'setup' ? (
        <>
          <p className={styles.lead}>This server is brand new. Create the password that protects it; you will use it to sign in from every device.</p>
          <PasswordForm mode="setup" url={server.url} openId={false} />
        </>
      ) : server.status === 'signed-out' ? (
        <PasswordForm mode="sign-in" url={server.url} openId={openId} />
      ) : null}
    </div>
  )
}
