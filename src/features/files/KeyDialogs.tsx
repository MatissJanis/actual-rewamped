import { useState } from 'react'
import { makeKey, testKey } from '../../data'
import { Button, Checkbox, Dialog, DialogActions, TextField, toast } from '../../ui'
import styles from './KeyDialogs.module.css'
import { fileProblem } from './errors'

type Props = { isOpen: boolean; onClose: () => void }

function PasswordInput({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string | null }) {
  const [show, setShow] = useState(false)
  return (
    <div className={styles.field}>
      <TextField label={label} type={show ? 'text' : 'password'} autoComplete="off" value={value} onChange={onChange} autoFocus isInvalid={!!error} errorMessage={error ?? undefined} />
      <Checkbox isSelected={show} onChange={setShow}>Show password</Checkbox>
    </div>
  )
}

/** Ask for the encryption password of a server file and keep the key if it fits. `onUnlocked` runs after success. */
export function EnterKeyDialog({ isOpen, onClose, cloudFileId, name, onUnlocked }: Props & { /** Omit for the open budget. */ cloudFileId?: string; name?: string; onUnlocked?: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  function submit() {
    setBusy(true)
    setError(null)
    testKey(password, cloudFileId)
      .then(() => {
        setPassword('')
        onClose()
        onUnlocked?.()
      })
      .catch((e: unknown) => setError(fileProblem(e)))
      .finally(() => setBusy(false))
  }
  return (
    <Dialog title="This budget is encrypted" isOpen={isOpen} onOpenChange={(open) => !open && onClose()} width={440}>
      <form onSubmit={(e) => (e.preventDefault(), submit())}>
        <p className={styles.text}>{name ? `"${name}" is` : 'It is'} end-to-end encrypted. Enter its encryption password to unlock it in this browser. The server never sees this password.</p>
        <PasswordInput label="Encryption password" value={password} onChange={setPassword} error={error} />
        <DialogActions>
          <Button variant="quiet" onPress={onClose}>Cancel</Button>
          <Button type="submit" variant="accent" isPending={busy} isDisabled={!password}>Unlock</Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}

/** Turn on end-to-end encryption for the open budget, or replace its key. Both reset sync. */
export function MakeKeyDialog({ isOpen, onClose, changing }: Props & { /** The budget already has a key. */ changing: boolean }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  function submit() {
    setBusy(true)
    setError(null)
    makeKey(password)
      .then(() => {
        setPassword('')
        toast(changing ? 'Encryption key changed' : 'Encryption is on')
        onClose()
      })
      .catch((e: unknown) => setError(fileProblem(e)))
      .finally(() => setBusy(false))
  }
  return (
    <Dialog title={changing ? 'Change the encryption key' : 'Turn on encryption'} isOpen={isOpen} onOpenChange={(open) => !open && onClose()} width={480}>
      <form onSubmit={(e) => (e.preventDefault(), submit())}>
        <p className={styles.text}>
          {changing
            ? 'A new key is made from the password you choose and everything on the server is replaced with a copy encrypted with it.'
            : 'Your budget is encrypted in this browser before it leaves, so the server only ever stores data it cannot read.'}
        </p>
        <ul className={styles.list}>
          <li>This resets sync: this browser's copy becomes the version on the server, and your other devices must download it again and enter the password.</li>
          <li>There is no way to recover a lost password. Without it, the copy on the server cannot be read by anyone, including you.</li>
        </ul>
        <PasswordInput label={changing ? 'New encryption password' : 'Encryption password'} value={password} onChange={setPassword} error={error} />
        <DialogActions>
          <Button variant="quiet" onPress={onClose}>Cancel</Button>
          <Button type="submit" variant="accent" isPending={busy} isDisabled={!password}>{changing ? 'Change key and reset sync' : 'Encrypt and reset sync'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  )
}
