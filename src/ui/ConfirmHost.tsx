import { useState, useSyncExternalStore } from 'react'
import { Button } from './Button'
import styles from './ConfirmHost.module.css'
import { Dialog, DialogActions } from './Dialog'
import { confirmStore } from './confirm'

/** Renders what `confirm()` asks. Mounted once, by the app root. */
export function ConfirmHost() {
  const request = useSyncExternalStore(confirmStore.subscribe, confirmStore.get)
  const [r, setLast] = useState(request)
  if (request && request !== r) setLast(request) // keep the words on screen while the dialog animates out
  return (
    <Dialog title={r?.title ?? ''} width={420} isOpen={!!request} onOpenChange={(open) => !open && confirmStore.answer(false)}>
      {r?.body && <div className={styles.body}>{r.body}</div>}
      <DialogActions>
        <Button variant="quiet" onPress={() => confirmStore.answer(false)}>{r?.cancelLabel ?? 'Cancel'}</Button>
        <Button variant={r?.danger ? 'danger' : 'accent'} className={styles.confirm} autoFocus onPress={() => confirmStore.answer(true)}>{r?.confirmLabel ?? 'Confirm'}</Button>
      </DialogActions>
    </Dialog>
  )
}
