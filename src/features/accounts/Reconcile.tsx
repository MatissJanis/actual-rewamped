import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Account } from '../../data'
import { date, money, months, parseMoney } from '../../format'
import { Button, Icon, Popover, PopoverTrigger, TextField, confetti, toast } from '../../ui'
import { clearedBalance, createReconciliationTransaction, finishReconciliation } from './actions'
import styles from './Reconcile.module.css'

const useCleared = (account: string) => useQuery({ queryKey: ['cleared-balance', account], queryFn: () => clearedBalance(account) })

/** Toolbar button: type the balance from your statement and start reconciling against it. */
export function ReconcileButton({ account, onStart, open, onOpenChange }: { account: Account; onStart: (statement: number) => void; /** Lets the screen open the popover (command bar). */ open?: boolean; onOpenChange?: (open: boolean) => void }) {
  const { data: cleared = 0 } = useCleared(account.id)
  const [text, setText] = useState<string | null>(null)
  const shown = text ?? money(cleared).replace('−', '-')
  const statement = parseMoney(shown)
  const last = Number(account.last_reconciled)
  return (
    <PopoverTrigger isOpen={open} onOpenChange={(now) => (now && setText(null), onOpenChange?.(now))}>
      <Button><Icon name="lock" size={16} />Reconcile</Button>
      <Popover aria-label="Reconcile this account" placement="bottom end">
        {(close) => (
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault()
              if (statement === null) return
              onStart(statement)
              close()
            }}
          >
            <p className={styles.lead}>Type the balance your bank shows. Then tick transactions cleared until the two agree.</p>
            <TextField label="Statement balance" autoFocus value={shown} onChange={setText} isInvalid={statement === null} errorMessage="That is not an amount" />
            <p className={styles.muted}>Cleared here: <span data-money="">{money(cleared)}</span></p>
            <div className={styles.row}>
              <span className={styles.muted}>{last ? `Last reconciled ${date(months.dayFromDate(new Date(last)))}` : 'Never reconciled'}</span>
              <Button variant="accent" type="submit" isDisabled={statement === null}>Start</Button>
            </div>
          </form>
        )}
      </Popover>
    </PopoverTrigger>
  )
}

/** Shown above the table while reconciling: how far the cleared balance is from the statement, and how to close the gap. */
export function ReconcileBanner({ account, statement, onExit }: { account: Account; statement: number; onExit: () => void }) {
  const { data: cleared } = useCleared(account.id)
  const [busy, setBusy] = useState(false)
  if (cleared === undefined) return null
  const diff = statement - cleared

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    try {
      await action()
    } catch {
      /* mutate already showed the error */
    } finally {
      setBusy(false)
    }
  }
  async function finish(el: HTMLElement) {
    if (!(await finishReconciliation(account.id, statement))) return toast('The cleared balance changed, so nothing was locked yet', { tone: 'error' })
    confetti(el)
    toast(`${account.name} is reconciled and locked`)
    onExit()
  }

  return (
    <div className={diff === 0 ? `${styles.banner} ${styles.ok}` : styles.banner} role="status">
      <Icon name={diff === 0 ? 'check' : 'lock'} size={18} />
      {diff === 0 ? (
        <p><b>Everything matches.</b> Your cleared balance equals the statement, <span data-money>{money(statement)}</span>.</p>
      ) : (
        <p>
          Cleared <b data-money>{money(cleared)}</b>, statement <b data-money>{money(statement)}</b>. <b data-money>{money(Math.abs(diff))}</b> {diff > 0 ? 'still to clear' : 'cleared too much'}.
        </p>
      )}
      <div className={styles.actions}>
        {diff === 0 ? (
          <Button variant="accent" size="sm" isPending={busy} onPress={(e) => void run(() => finish(e.target as HTMLElement))}><Icon name="lock" size={16} />Lock and finish</Button>
        ) : (
          <Button size="sm" isPending={busy} onPress={() => void run(() => createReconciliationTransaction(account.id, diff))}>Add an adjustment of <span data-money="">{money(diff, { sign: true })}</span></Button>
        )}
        <Button variant="quiet" size="sm" onPress={onExit}>{diff === 0 ? 'Not now' : 'Stop'}</Button>
      </div>
    </div>
  )
}
