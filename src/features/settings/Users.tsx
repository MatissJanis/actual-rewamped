import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { UserEntity } from '@actual-app/core/types/models'
import { invalidateAll, useBudgetFile, useServer } from '../../data'
import { send } from '../../engine'
import { Button, Checkbox, FormSection, Icon, Select, Skeleton, Switch, TextField, confirm, toast } from '../../ui'
import { serverProblem } from '../files/errors'
import styles from './Settings.module.css'

const roles = [{ id: 'BASIC', label: 'Basic' }, { id: 'ADMIN', label: 'Admin' }]

// Admin calls answer `{ error }` instead of throwing; this makes them throw so one handler can report them.
async function call<T>(job: Promise<T>) {
  const res = await job
  if (res && typeof res === 'object' && 'error' in res && res.error) throw new Error(String(res.error))
  await invalidateAll()
  return res
}
const report = (e: unknown) => toast(serverProblem(e), { tone: 'error' })

function Directory() {
  const { data: users, isError } = useQuery({ queryKey: ['users'], queryFn: () => call(send('users-get')) })
  const [userName, setUserName] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [role, setRole] = useState('BASIC')
  const list = Array.isArray(users) ? users : []
  const update = (u: UserEntity, patch: Partial<UserEntity>) => void call(send('user-update', { ...u, ...patch } as UserEntity)).catch(report)

  async function remove(u: UserEntity) {
    if (!(await confirm({ title: `Remove ${u.displayName || u.userName}?`, body: 'They can no longer sign in to this server, and lose access to every budget shared with them. Budgets they own stay on the server.', confirmLabel: 'Remove user', danger: true }))) return
    await call(send('user-delete-all', [u.id])).catch(report)
  }

  return (
    <FormSection title="User directory">
      {isError ? <p className={styles.dialogText}>The user list could not be loaded from the server.</p> : !users ? <Skeleton height={48} /> : (
        <ul className={styles.users}>
          {list.map((u) => (
            <li key={u.id} className={styles.user}>
              <b>{u.displayName || u.userName}</b>
              <span>{u.userName}</span>
              {u.owner ? <span className={styles.pill}>Server owner</span> : <Select aria-label={`Role of ${u.userName}`} value={u.role} onChange={(v) => update(u, { role: v })} items={roles} />}
              <Switch aria-label={`${u.userName} can sign in`} isSelected={u.enabled} isDisabled={u.owner} onChange={(v) => update(u, { enabled: v })} />
              <Button variant="quiet" iconOnly aria-label={`Remove ${u.userName}`} isDisabled={u.owner} onPress={() => void remove(u)}><Icon name="trash" /></Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className={styles.addUser}
        onSubmit={(e) => {
          e.preventDefault()
          void call(send('user-add', { userName: userName.trim(), displayName: displayName.trim(), role, enabled: true, owner: false }))
            .then(() => (setUserName(''), setDisplayName(''), toast('User added')))
            .catch(report)
        }}
      >
        <TextField label="Username at your provider" value={userName} onChange={setUserName} autoComplete="off" />
        <TextField label="Display name" value={displayName} onChange={setDisplayName} autoComplete="off" />
        <Select label="Role" value={role} onChange={setRole} items={roles} />
        <Button type="submit" variant="accent" isDisabled={!userName.trim()}><Icon name="plus" />Add user</Button>
      </form>
    </FormSection>
  )
}

function FileAccess({ fileId, budgetName }: { fileId: string; budgetName: string }) {
  const { data } = useQuery({ queryKey: ['file-access', fileId], queryFn: () => call(send('access-get-available-users', fileId)) })
  const users = Array.isArray(data) ? data : []

  async function makeOwner(userId: string, name: string) {
    if (!(await confirm({ title: `Make ${name} the owner?`, body: `${name} takes over "${budgetName}" on the server and decides who can open it. You keep access only if they leave it shared with you.`, confirmLabel: 'Transfer ownership', danger: true }))) return
    await call(send('transfer-ownership', { fileId, newUserId: userId })).catch(report)
  }

  return (
    <FormSection title={`Who can open "${budgetName}"`}>
      {!data ? <Skeleton height={48} /> : users.length === 0 ? <p className={styles.dialogText}>No other users on this server yet. Add them to the directory first.</p> : (
        <ul className={styles.users}>
          {users.map((u) => {
            const name = u.displayName || u.userName
            return (
              <li key={u.userId} className={styles.user}>
                <b>{name}</b>
                <span>{u.userName}</span>
                {u.owner ? <span className={styles.pill}>Owner</span> : <span />}
                <Checkbox isSelected={!!u.haveAccess || !!u.owner} isDisabled={!!u.owner} onChange={(v) => void call<unknown>(v ? send('access-add', { fileId, userId: u.userId }) : send('access-delete-all', { fileId, ids: [u.userId] })).catch(report)}>Has access</Checkbox>
                <Button size="sm" isDisabled={!!u.owner} onPress={() => void makeOwner(u.userId, name)}>Make owner</Button>
              </li>
            )
          })}
        </ul>
      )}
    </FormSection>
  )
}

/** Multi-user management, for servers that sign people in with OpenID: the user directory (server admins) and who can open this budget. */
export function Users() {
  const { data: server } = useServer()
  const { data: file } = useBudgetFile()
  if (server?.status !== 'signed-in' || !server.multiuser) return null
  const admin = server.user?.permission === 'ADMIN'
  if (!admin && !file?.cloudFileId) return null
  return (
    <>
      {admin && <Directory />}
      {file?.cloudFileId && <FileAccess fileId={file.cloudFileId} budgetName={file.budgetName ?? 'this budget'} />}
    </>
  )
}
