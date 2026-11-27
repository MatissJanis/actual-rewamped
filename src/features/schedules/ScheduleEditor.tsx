import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useBlocker } from 'react-router'
import type { RecurConfig } from '@actual-app/core/types/models'
import { mutate, useAccounts, usePayees } from '../../data'
import { date as formatDate, money } from '../../format'
import { AccountPicker, AmountInput, BackLink, Button, Card, CardRow, ColumnHeader, DateInput, EmptyState, Icon, Link, PageHeader, Pane, PayeePicker, Select, Skeleton, Switch, Table, TableCell, TableHeader, TableRow, TextField, cardAccent, confirm, cx, toast, useAccent, useGo } from '../../ui'
import { Field, RecurrenceBuilder } from './RecurrenceBuilder'
import styles from './ScheduleEditor.module.css'
import { StatusChip, UpcomingLengthSelect } from './SchedulesScreen'
import { defaultRecurrence, describeDate, fieldsOf, findMatching, isRecurring, linkTransactions, relativeDay, runScheduleService, toConditions, useLinkedTransactions, useSchedules, useUpcomingDates } from './data'
import type { AmountOp, Fields, LinkedTransaction, Schedule } from './data'

/** The editor for one schedule (`id`), or for a new one (`id === 'new'`). Takes the place of the list. */
export function ScheduleEditor({ id }: { id: string }) {
  const { data } = useSchedules()
  const schedule = id === 'new' ? undefined : data?.schedules.find((s) => s.id === id)
  if (!data) return <><PageHeader kicker="Schedule" title=" " /><Pane main padded><div className={styles.skeletons}>{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} height={34} />)}</div></Pane></>
  if (id !== 'new' && !schedule) {
    return <Pane main><EmptyState icon="schedules" title="That schedule is gone" action={<Link to="/schedules" className={styles.textLink}>Back to schedules</Link>}>It may have been deleted on another device.</EmptyState></Pane>
  }
  return <Form schedule={schedule} budgetUpcoming={data.upcomingLength} />
}

const ops: { id: AmountOp; label: string }[] = [{ id: 'is', label: 'is exactly' }, { id: 'isapprox', label: 'is approximately' }, { id: 'isbetween', label: 'is between' }]
const directions = [{ id: 'out', label: 'Payment' }, { id: 'in', label: 'Deposit' }]

function Form({ schedule, budgetUpcoming }: { schedule?: Schedule; budgetUpcoming: string }) {
  const go = useGo()
  const [f, setFields] = useState(() => fieldsOf(schedule))
  const [saving, setSaving] = useState(false)
  const [initial] = useState(() => JSON.stringify(f))
  const dirty = JSON.stringify(f) !== initial
  const leaving = useRef(false) // set once the form is saved or the schedule deleted, so the guard lets that navigation through
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaving.current && currentLocation.pathname + currentLocation.search !== nextLocation.pathname + nextLocation.search)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    void confirm({ title: 'Leave without saving?', body: 'The changes to this schedule have not been saved.', confirmLabel: 'Discard changes', danger: true }).then((ok) => (ok ? blocker.proceed() : blocker.reset()))
  }, [blocker])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [dirty])
  const set = (patch: Partial<Fields>) => setFields((old) => ({ ...old, ...patch }))
  const { data: payees = [] } = usePayees()
  const { data: accounts = [] } = useAccounts()
  const account = accounts.find((a) => a.id === f.account)
  useAccent(account ? cardAccent(account.color) : undefined)

  const recurring = isRecurring(f.date)
  const dates = useUpcomingDates(recurring ? (f.date as RecurConfig) : null, 4)
  const upcoming = recurring ? (dates.isError ? [] : (dates.data ?? [])) : [f.date as string]
  const title = f.name.trim() || payees.find((p) => p.id === f.payee)?.name || (schedule ? 'Unnamed schedule' : 'New schedule')
  const sign = f.outflow ? -1 : 1

  async function save() {
    setSaving(true)
    try {
      const conditions = toConditions(schedule?._conditions ?? [], f)
      const fields = { name: f.name, posts_transaction: f.posts, custom_upcoming_length: f.upcoming }
      if (schedule) await mutate('schedule/update', { schedule: { id: schedule.id, ...fields }, conditions })
      else await mutate('schedule/create', { schedule: fields, conditions })
      if (f.posts) await runScheduleService() // a schedule that posts by itself and is due today posts now
      toast(schedule ? `Saved ${title}` : `Created ${title}`)
      leaving.current = true
      go('/schedules')
    } catch {
      setSaving(false) // mutate already showed why
    }
  }

  async function remove() {
    if (!schedule || !(await confirm({ title: `Delete ${title}?`, body: 'The schedule and its rule are removed. Transactions it already matched stay where they are.', confirmLabel: 'Delete schedule', danger: true }))) return
    await mutate('schedule/delete', { id: schedule.id }).then(() => {
      toast(`Deleted ${title}`)
      leaving.current = true
      go('/schedules')
    }, () => {})
  }

  return (
    <>
      <PageHeader
        toolbar={
          <>
            <BackLink to="/schedules">Schedules</BackLink>
            {schedule && <StatusChip status={schedule.status} />}
          </>
        }
        title={title}
        hero={
          <Card hero palette={account?.color} aria-hidden>
            <CardRow><span className={styles.cardKicker}>{recurring ? 'Next dates' : 'One time'}</span><span className={styles.cardSmall} data-money="">{money(sign * f.amount)}</span></CardRow>
            {upcoming.length ? (
              <ol className={styles.cardDates}>
                {upcoming.map((d, i) => <li key={d + i}><b>{formatDate(d)}</b><span>{relativeDay(d)}</span></li>)}
              </ol>
            ) : <span className={styles.cardSmall}>No dates left with these settings.</span>}
          </Card>
        }
      >
        {describeDate(f.date)}
      </PageHeader>

      <Pane main padded className={styles.fit}>
        <section className={styles.section}>
          <h2 className={styles.heading}>What</h2>
          <Field label="Name" description="Optional. Without one, the payee names it.">
            <TextField aria-label="Schedule name" className={styles.wide} value={f.name} onChange={(name) => set({ name })} placeholder="Rent, Netflix, Salary" />
          </Field>
          <Field label="Payee">
            <PayeePicker aria-label="Payee" className={styles.wide} clearable value={f.payee} onChange={(payee) => set({ payee })} />
          </Field>
          <Field label="Account" description={!f.account ? 'Without an account the schedule cannot post or show as upcoming.' : undefined}>
            <AccountPicker aria-label="Account" className={styles.wide} clearable value={f.account} onChange={(account) => set({ account })} />
          </Field>
          <Field label="Amount" description={f.amountOp === 'isapprox' ? 'Matches amounts within 7.5% either way.' : undefined}>
            <Select aria-label="Payment or deposit" items={directions} value={f.outflow ? 'out' : 'in'} onChange={(v) => set({ outflow: v === 'out' })} />
            <Select aria-label="Amount is" items={ops} value={f.amountOp} onChange={(amountOp) => set({ amountOp, amount2: amountOp === 'isbetween' && f.amount2 < f.amount ? f.amount : f.amount2 })} />
            <AmountInput aria-label={f.amountOp === 'isbetween' ? 'Lowest amount' : 'Amount'} className={styles.money} value={f.amount} onCommit={(v) => set({ amount: Math.abs(v) })} />
            {f.amountOp === 'isbetween' && (
              <>
                <span className={styles.joiner}>and</span>
                <AmountInput aria-label="Highest amount" className={styles.money} value={f.amount2} onCommit={(v) => set({ amount2: Math.abs(v) })} />
              </>
            )}
          </Field>
        </section>

        <section className={styles.section}>
          <h2 className={styles.heading}>When</h2>
          <Field label="Repeats" description={recurring ? describeDate(f.date) : 'Happens once.'}>
            <Switch aria-label="Repeats" isSelected={recurring} onChange={(on) => set({ date: on ? defaultRecurrence(f.date as string) : (f.date as RecurConfig).start })} />
          </Field>
          {recurring
            ? <RecurrenceBuilder value={f.date as RecurConfig} onChange={(date) => set({ date })} />
            : <Field label="Date"><DateInput aria-label="Date" value={f.date as string} onChange={(d) => d && set({ date: d })} /></Field>}
        </section>

        <section className={styles.section}>
          <h2 className={styles.heading}>Options</h2>
          <Field label="Automatically add transaction" description="Enters the transaction in the account on the day, instead of waiting for you to add or import it.">
            <Switch aria-label="Automatically add transaction" isSelected={f.posts} onChange={(posts) => set({ posts })} />
          </Field>
          <Field label="Upcoming length" description="How far ahead this schedule shows as upcoming.">
            <UpcomingLengthSelect inherit={budgetUpcoming} value={f.upcoming} onChange={(upcoming) => set({ upcoming })} />
          </Field>
        </section>

        <footer className={styles.footer}>
          {schedule && <Button variant="danger" onPress={() => void remove()}><Icon name="trash" size={16} />Delete</Button>}
          {schedule && <Link to={`/rules?id=${schedule.rule}`} className={styles.textLink}><Icon name="rules" size={16} />Edit as rule</Link>}
          <span className={styles.grow} />
          <Button onPress={() => go('/schedules')}>Cancel</Button>
          <Button variant="accent" isPending={saving} onPress={() => void save()}>{schedule ? 'Save' : 'Add schedule'}</Button>
        </footer>
      </Pane>

      {schedule && <Transactions schedule={schedule} fields={f} />}
    </>
  )
}

const SHOWN = 100 // ponytail: newest 100 rows, no virtualiser; a schedule rarely has more. Virtualise if one does.

/** Transactions linked to the schedule, and a way to find and link the ones that fit it. */
function Transactions({ schedule, fields }: { schedule: Schedule; fields: Fields }) {
  const [mode, setMode] = useState<'linked' | 'matching'>('linked')
  const linked = useLinkedTransactions(schedule.id)
  const conditions = toConditions(schedule._conditions, fields)
  const matching = useQuery({ queryKey: ['schedule-matching', schedule.id, conditions], queryFn: () => findMatching(conditions, schedule.id), enabled: mode === 'matching', placeholderData: keepPreviousData })
  const rows: LinkedTransaction[] | undefined = mode === 'linked' ? linked.data : matching.data
  const link = (ids: string[], to: string | null, done: string) => void linkTransactions(ids, to).then(() => toast(done), () => {})

  return (
    <Pane className={styles.fit}>
      <div className={styles.txHead}>
        <h2 className={styles.heading}>Transactions</h2>
        <div className={styles.segments} role="group" aria-label="Which transactions">
          <button type="button" aria-pressed={mode === 'linked'} onClick={() => setMode('linked')}>Linked{linked.data ? ` (${linked.data.length})` : ''}</button>
          <button type="button" aria-pressed={mode === 'matching'} onClick={() => setMode('matching')}>Find matching</button>
        </div>
        <span className={styles.grow} />
        {mode === 'matching' && !!rows?.length && <Button size="sm" onPress={() => link(rows.map((t) => t.id), schedule.id, `Linked ${rows.length} transactions`)}>Link all {rows.length}</Button>}
      </div>
      {!rows ? (
        <div className={styles.skeletons}>{[0, 1, 2].map((i) => <Skeleton key={i} height={34} />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState icon={mode === 'linked' ? 'transfer' : 'search'} title={mode === 'linked' ? 'No linked transactions yet' : 'Nothing else matches'}>
          {mode === 'linked'
            ? 'When a transaction fits this schedule it is linked here, and the schedule moves on to its next date.'
            : 'No unlinked transaction fits the payee, account, amount and dates above. Matching follows the form as you change it.'}
        </EmptyState>
      ) : (
        <Table aria-label={mode === 'linked' ? 'Linked transactions' : 'Matching transactions'} columns="112px minmax(110px, 1fr) minmax(110px, 1fr) minmax(80px, 1.2fr) 120px 84px">
          <TableHeader>
            <ColumnHeader>Date</ColumnHeader>
            <ColumnHeader>Payee</ColumnHeader>
            <ColumnHeader>Account</ColumnHeader>
            <ColumnHeader>Notes</ColumnHeader>
            <ColumnHeader numeric>Amount</ColumnHeader>
            <ColumnHeader />
          </TableHeader>
          {rows.slice(0, SHOWN).map((t) => (
            <TableRow key={t.id}>
              <TableCell className={styles.tabular}>{formatDate(t.date)}</TableCell>
              <TableCell strong>{t.payee}</TableCell>
              <TableCell muted>{t.account}</TableCell>
              <TableCell muted>{t.notes}</TableCell>
              <TableCell numeric data-money="" className={cx(styles.strong, t.amount > 0 && styles.income)}>{money(t.amount)}</TableCell>
              <TableCell className={styles.rowAction}>
                {mode === 'linked'
                  ? <Button variant="quiet" size="sm" aria-label={`Unlink the transaction of ${formatDate(t.date)}`} onPress={() => link([t.id], null, 'Unlinked the transaction')}>Unlink</Button>
                  : <Button size="sm" aria-label={`Link the transaction of ${formatDate(t.date)}`} onPress={() => link([t.id], schedule.id, 'Linked the transaction')}>Link</Button>}
              </TableCell>
            </TableRow>
          ))}
          {rows.length > SHOWN && <p className={styles.more}>Showing the newest {SHOWN} of {rows.length}.</p>}
        </Table>
      )}
    </Pane>
  )
}
