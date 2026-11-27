import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { q } from '@actual-app/core/shared/query'
import { getScheduledAmount } from '@actual-app/core/shared/schedules'
import type { DiscoverScheduleEntity } from '@actual-app/core/types/models'
import { invalidateAll, useAccounts, usePayees } from '../../data'
import { send } from '../../engine'
import { Button, Checkbox, ColumnHeader, Dialog, DialogActions, EmptyState, Skeleton, Table, TableCell, TableHeader, TableRow, cx, toast } from '../../ui'
import styles from './ScheduleEditor.module.css'
import { amountText, describeRecurrence } from './data'

/** Looks through transaction history for payments that repeat, and creates schedules from the ones you tick. */
export function FindSchedules({ isOpen, onOpenChange }: { isOpen: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog title="Find schedules" width={860} isOpen={isOpen} onOpenChange={onOpenChange}>
      {(close) => <Candidates close={close} />}
    </Dialog>
  )
}

function Candidates({ close }: { close: () => void }) {
  // gcTime 0: look again each time the dialog opens
  const { data, isError } = useQuery({ queryKey: ['schedules-discover'], queryFn: () => send('schedule/discover') as Promise<DiscoverScheduleEntity[]>, gcTime: 0 })
  const { data: payees = [] } = usePayees()
  const { data: accounts = [] } = useAccounts()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const name = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? ''
  const toggle = (ids: string[], on: boolean) => setPicked((old) => new Set(on ? [...old, ...ids] : [...old].filter((id) => !ids.includes(id))))

  async function create() {
    setBusy(true)
    try {
      const chosen = (data ?? []).filter((s) => picked.has(s.id))
      for (const s of chosen) {
        const id = await send('schedule/create', { conditions: s._conditions })
        // Link the transactions it was found from, as the official client does.
        const { filters } = await send('make-filters-from-conditions', { conditions: s._conditions })
        if (!filters.length) continue
        const { data: found } = await send('query', q('transactions').filter({ $and: filters }).select('id').serialize())
        await send('transactions-batch-update', { updated: (found as { id: string }[]).map((t) => ({ id: t.id, schedule: id })) })
      }
      toast(chosen.length === 1 ? 'Created 1 schedule' : `Created ${chosen.length} schedules`)
      close()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not create the schedules', { tone: 'error' })
    } finally {
      setBusy(false)
      await invalidateAll()
    }
  }

  if (isError) return <EmptyState icon="warn" title="Could not search your history">Close this and try again.</EmptyState>
  if (!data) return <div className={styles.skeletons}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={34} />)}</div>
  if (data.length === 0) return <EmptyState icon="search" title="Nothing repeats yet">Actual looks for payees paid at a steady rhythm for similar amounts. Come back once there is more history.</EmptyState>

  const all = data.map((s) => s.id)
  return (
    <>
      <p className={styles.lead}>These payments look like they repeat. Tick the ones to turn into schedules; their past transactions are linked for you.</p>
      <Table aria-label="Possible schedules" columns="36px minmax(120px, 1.2fr) minmax(100px, 1fr) minmax(160px, 1.6fr) 130px" className={styles.inset}>
        <TableHeader>
          <ColumnHeader><Checkbox aria-label="Select all" isSelected={picked.size === all.length} isIndeterminate={picked.size > 0 && picked.size < all.length} onChange={(on) => toggle(all, on)} /></ColumnHeader>
          <ColumnHeader>Payee</ColumnHeader>
          <ColumnHeader>Account</ColumnHeader>
          <ColumnHeader>When</ColumnHeader>
          <ColumnHeader numeric>Amount</ColumnHeader>
        </TableHeader>
        {data.map((s) => {
          const payee = name(payees, s.payee)
          const op = s._conditions.find((c) => c.field === 'amount')?.op ?? 'is'
          return (
            <TableRow key={s.id} selected={picked.has(s.id)} onClick={(e) => !(e.target as HTMLElement).closest('label') && toggle([s.id], !picked.has(s.id))}>
              <TableCell className={styles.tick}><Checkbox aria-label={`Select ${payee}`} isSelected={picked.has(s.id)} onChange={(on) => toggle([s.id], on)} /></TableCell>
              <TableCell strong>{payee}</TableCell>
              <TableCell muted>{name(accounts, s.account)}</TableCell>
              <TableCell muted>{describeRecurrence(s.date)}</TableCell>
              <TableCell numeric data-money="" className={cx(styles.strong, getScheduledAmount(s.amount) > 0 && styles.income)}>{amountText(s.amount, op)}</TableCell>
            </TableRow>
          )
        })}
      </Table>
      <DialogActions>
        <Button onPress={close}>Cancel</Button>
        <Button variant="accent" isDisabled={picked.size === 0} isPending={busy} onPress={() => void create()}>{picked.size > 1 ? `Create ${picked.size} schedules` : 'Create schedule'}</Button>
      </DialogActions>
    </>
  )
}
