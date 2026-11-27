import { useState } from 'react'
import type { CSSProperties } from 'react'
import { useSearchParams } from 'react-router'
import { UPCOMING_LENGTH_PRESET_VALUES, getScheduledAmount, isCustomUpcomingLength } from '@actual-app/core/shared/schedules'
import { mutate, useAccounts, usePayees } from '../../data'
import { date as formatDate, money, monthShort, months } from '../../format'
import {
  Button, Card, CardRow, ColumnHeader, EmptyState, Icon, Link, Menu, MenuItem, MenuSeparator, MenuTrigger, PageHeader, Pane, Popover, PopoverTrigger,
  SearchField, Select, Skeleton, Switch, Table, TableCell, TableHeader, TableRow, TextField, cardAccent, confirm, cx, toast, useGo,
} from '../../ui'
import { FindSchedules } from './FindSchedules'
import { ScheduleEditor } from './ScheduleEditor'
import styles from './SchedulesScreen.module.css'
import { amountText, describeDate, isRecurring, relativeDay, upcomingLabel, useSchedules } from './data'
import type { Occurrence, Schedule, UpcomingUnit } from './data'

const statusLabel: Record<Schedule['status'], string> = { missed: 'Missed', due: 'Due today', upcoming: 'Upcoming', paid: 'Paid', scheduled: 'Scheduled', completed: 'Completed' }

export function StatusChip({ status }: { status: Schedule['status'] }) {
  return <span className={cx(styles.chip, styles[status])}>{statusLabel[status]}</span>
}

/** `/schedules` is the list; `/schedules?id=<id>` (or `id=new`) is the editor for one schedule. */
export function SchedulesScreen() {
  const [params] = useSearchParams()
  const id = params.get('id')
  return id ? <ScheduleEditor key={id} id={id} /> : <ScheduleList />
}

function useNames() {
  const { data: payees = [] } = usePayees()
  const { data: accounts = [] } = useAccounts()
  const payee = new Map(payees.map((p) => [p.id, p.name]))
  const account = new Map(accounts.map((a) => [a.id, a]))
  return {
    payee: (s: Schedule) => payee.get(s._payee) ?? '',
    account: (s: Schedule) => account.get(s._account),
    title: (s: Schedule) => s.name || payee.get(s._payee) || 'Unnamed schedule',
  }
}

function ScheduleList() {
  const { data } = useSchedules()
  const names = useNames()
  const go = useGo()
  const [search, setSearch] = useState('')
  const [showCompleted, setShowCompleted] = useState(false)
  const [finding, setFinding] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean } | null>(null) // null: the engine's order, soonest first with completed last

  const all = data?.schedules ?? []
  const count = (status: Schedule['status']) => all.filter((s) => s.status === status).length
  const needle = search.trim().toLowerCase()
  const rows = all
    .filter((s) => showCompleted || s.status !== 'completed')
    .filter((s) => !needle || [names.title(s), names.payee(s), names.account(s)?.name, amountText(s._amount, s._amountOp), statusLabel[s.status], describeDate(s._date), s.next_date && formatDate(s.next_date)].some((t) => t?.toLowerCase().includes(needle)))
  if (sort) {
    const value = sortValues(names)[sort.key]
    rows.sort((a, b) => {
      const [x, y] = [value(a), value(b)]
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * (sort.desc ? -1 : 1)
    })
  }
  // asc, then desc, then back to the default order
  const column = (key: SortKey) => ({ sort: sort?.key === key ? (sort.desc ? 'desc' : 'asc') : null, onSort: () => setSort(sort?.key !== key ? { key, desc: false } : sort.desc ? null : { key, desc: true }) }) as const
  const completed = count('completed')
  const next = data?.comingUp[0]
  const summary = [[count('missed'), 'missed'], [count('due'), 'due today'], [count('upcoming'), 'upcoming'], [count('paid'), 'paid']] as const

  return (
    <>
      <PageHeader kicker="Coming up" title="Schedules" hero={next && <NextUp next={next} names={names} />}>
        {!data ? null : all.length === 0 ? 'Bills, subscriptions and paydays that repeat.' : (
          <>
            {summary.filter(([n]) => n > 0).map(([n, label], i) => <span key={label}>{i > 0 && <> &nbsp;·&nbsp; </>}<b className={label === 'missed' ? styles.late : undefined}>{n}</b> {label}</span>)}
            {summary.every(([n]) => n === 0) && 'Nothing is due in the upcoming period.'}
          </>
        )}
      </PageHeader>

      {data && data.comingUp.length > 1 && <Timeline items={data.comingUp.slice(0, 8)} names={names} />}

      <Pane main className={styles.fit}>
        <div className={styles.bar}>
          <SearchField aria-label="Search schedules" placeholder="Search schedules" className={styles.search} value={search} onChange={setSearch} />
          {completed > 0 && <Switch className={styles.toggle} isSelected={showCompleted} onChange={setShowCompleted}>Show completed</Switch>}
          <span className={styles.grow} />
          {data && <UpcomingLength value={data.upcomingLength} />}
          <Button onPress={() => setFinding(true)}><Icon name="sparkle" size={16} />Find schedules</Button>
          <Button variant="accent" onPress={() => go('/schedules?id=new')}><Icon name="plus" size={16} />Add schedule</Button>
        </div>
        {!data ? (
          <div className={styles.loading}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={34} />)}</div>
        ) : all.length === 0 ? (
          <EmptyState icon="schedules" title="No schedules yet" action={<Button variant="accent" onPress={() => setFinding(true)}>Find schedules in my history</Button>}>
            A schedule is a bill, subscription or payday that repeats. Actual shows it ahead of time and matches the transaction when it arrives.
          </EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState icon="search" title="No schedules match">Try a payee, an account, an amount or a status such as "missed".</EmptyState>
        ) : (
          <Table aria-label="Schedules" className={styles.table} columns="minmax(140px, 1.7fr) minmax(70px, 1fr) minmax(70px, 1fr) 112px 104px 132px 36px">
            <TableHeader>
              <ColumnHeader {...column('name')}>Schedule</ColumnHeader>
              <ColumnHeader {...column('payee')}>Payee</ColumnHeader>
              <ColumnHeader {...column('account')}>Account</ColumnHeader>
              <ColumnHeader {...column('date')}>Next date</ColumnHeader>
              <ColumnHeader {...column('status')}>Status</ColumnHeader>
              <ColumnHeader numeric {...column('amount')}>Amount</ColumnHeader>
              <ColumnHeader />
            </TableHeader>
            {rows.map((s) => <Row key={s.id} schedule={s} names={names} />)}
          </Table>
        )}
      </Pane>
      <FindSchedules isOpen={finding} onOpenChange={setFinding} />
    </>
  )
}

type Names = ReturnType<typeof useNames>

const statusOrder: Schedule['status'][] = ['missed', 'due', 'upcoming', 'scheduled', 'paid', 'completed']
type SortKey = 'name' | 'payee' | 'account' | 'date' | 'status' | 'amount'
const sortValues = (names: Names): Record<SortKey, (s: Schedule) => string | number> => ({
  name: (s) => names.title(s).toLowerCase(),
  payee: (s) => names.payee(s).toLowerCase(),
  account: (s) => names.account(s)?.name.toLowerCase() ?? '',
  date: (s) => s.next_date ?? '',
  status: (s) => statusOrder.indexOf(s.status),
  amount: (s) => getScheduledAmount(s._amount),
})

function Row({ schedule: s, names }: { schedule: Schedule; names: Names }) {
  const go = useGo()
  const account = names.account(s)
  const title = names.title(s)
  const amount = typeof s._amount === 'object' && s._amount ? s._amount.num1 : (s._amount ?? 0)
  const open = `/schedules?id=${s.id}`
  const done = s.status === 'completed' // includes a paid one-off the engine has not flagged yet
  const act = (run: () => Promise<unknown>, done: string) => void run().then(() => toast(done), () => {})

  async function remove() {
    if (!(await confirm({ title: `Delete ${title}?`, body: 'The schedule and its rule are removed. Transactions it already matched stay where they are.', confirmLabel: 'Delete schedule', danger: true }))) return
    act(() => mutate('schedule/delete', { id: s.id }), `Deleted ${title}`)
  }

  return (
    <TableRow className={cx(styles.row, done && styles.done)} onClick={(e) => !(e.target as HTMLElement).closest('button, a') && go(open)}>
      <TableCell className={styles.nameCell}>
        <Link to={open} className={styles.name}>{title}</Link>
        <span className={styles.when}>
          {s.posts_transaction && <span className={styles.auto} role="img" aria-label="Adds the transaction automatically" title="Adds the transaction automatically"><Icon name="sync" size={12} /></span>}
          {describeDate(s._date)}
        </span>
      </TableCell>
      <TableCell muted>{names.payee(s) || <span className={styles.none}>Any payee</span>}</TableCell>
      <TableCell muted>
        {account ? <span className={styles.account}><i style={{ background: cardAccent(account.color) }} /><span>{account.name}</span></span> : <span className={styles.flag}><Icon name="warn" size={14} />No account</span>}
      </TableCell>
      <TableCell className={styles.dateCell}>
        {s.next_date ? <>{formatDate(s.next_date)}{!done && <span className={styles.when}>{relativeDay(s.next_date)}</span>}</> : <span className={styles.none}>None</span>}
      </TableCell>
      <TableCell><StatusChip status={s.status} /></TableCell>
      <TableCell numeric data-money="" className={cx(styles.amount, amount > 0 && styles.income)}>
        {typeof s._amount === 'object' && s._amount
          ? <>{money(s._amount.num1)}<span className={styles.range}>to {money(s._amount.num2)}</span></>
          : <>{s._amountOp === 'isapprox' && <span className={styles.approx}>about </span>}{money(amount)}</>}
      </TableCell>
      <TableCell className={styles.menuCell}>
        <MenuTrigger>
          <Button variant="quiet" size="sm" iconOnly aria-label={`Actions for ${title}`}><Icon name="more" /></Button>
          <Menu placement="bottom end">
            <MenuItem icon="edit" href={open}>Edit</MenuItem>
            {!done && account && <MenuItem icon="plus" onAction={() => act(() => mutate('schedule/post-transaction', { id: s.id }), `Posted ${title}`)}>Post transaction</MenuItem>}
            {!done && account && <MenuItem icon="calendar" onAction={() => act(() => mutate('schedule/post-transaction', { id: s.id, today: true }), `Posted ${title} for today`)}>Post transaction today</MenuItem>}
            {!done && isRecurring(s._date) && <MenuItem icon="right" onAction={() => act(() => mutate('schedule/skip-next-date', { id: s.id }), `Skipped the next date of ${title}`)}>Skip next date</MenuItem>}
            {s.completed
              ? <MenuItem icon="undo" onAction={() => act(() => mutate('schedule/update', { schedule: { id: s.id, completed: false }, resetNextDate: true }), `Restarted ${title}`)}>Restart</MenuItem>
              : !done && <MenuItem icon="check" onAction={() => act(() => mutate('schedule/update', { schedule: { id: s.id, completed: true } }), `Completed ${title}`)}>Complete</MenuItem>}
            <MenuSeparator />
            <MenuItem icon="trash" danger onAction={() => void remove()}>Delete</MenuItem>
          </Menu>
        </MenuTrigger>
      </TableCell>
    </TableRow>
  )
}

/** The rich colour moment: the very next payment, wearing its account's card colours. */
function NextUp({ next, names }: { next: Occurrence; names: Names }) {
  const account = names.account(next.schedule)
  return (
    <Link to={`/schedules?id=${next.schedule.id}`} className={styles.heroLink} aria-label={`Next up: ${names.title(next.schedule)}, ${money(next.amount)}, ${relativeDay(next.date)}`}>
      <Card hero palette={account?.color}>
        <CardRow><span className={styles.cardKicker}>{next.date < months.currentDay() ? 'Overdue' : 'Next up'}</span><span className={styles.cardWhen}>{relativeDay(next.date)}</span></CardRow>
        <div>
          <div className={styles.cardAmount} data-money="">{money(next.amount)}</div>
          <div className={styles.cardName}>{names.title(next.schedule)}</div>
        </div>
        <CardRow><span className={styles.cardFoot}>{account?.name ?? 'No account'}</span><span className={styles.cardFoot}>{formatDate(next.date)}</span></CardRow>
      </Card>
    </Link>
  )
}

/** The next month of payments as a strip of calendar tiles. */
function Timeline({ items, names }: { items: Occurrence[]; names: Names }) {
  const today = months.currentDay()
  return (
    <Pane className={styles.timeline} aria-label="The next month">
      <ol className={styles.track}>
        {items.map((o, i) => {
          const account = names.account(o.schedule)
          return (
            <li key={o.id} style={{ '--i': i, '--dot': account ? cardAccent(account.color) : 'var(--ink-3)' } as CSSProperties}>
              <Link to={`/schedules?id=${o.schedule.id}`} className={cx(styles.stop, o.date < today && styles.stopLate, o.date === today && styles.stopToday)}>
                <span className={styles.day}><b>{months.getDay(o.date)}</b>{monthShort(o.date)}</span>
                <span className={styles.stopText}>
                  <span className={styles.stopName}>{names.title(o.schedule)}</span>
                  <span className={styles.stopAmount}><span data-money="">{money(o.amount)}</span><em>{relativeDay(o.date)}</em></span>
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
    </Pane>
  )
}

const unitItems: { id: UpcomingUnit; label: string }[] = [{ id: 'day', label: 'days' }, { id: 'week', label: 'weeks' }, { id: 'month', label: 'months' }, { id: 'year', label: 'years' }]

/** Pick an upcoming length: Actual's presets, or a custom number of days, weeks, months or years. `inherit` adds a "same as the budget" choice. */
export function UpcomingLengthSelect({ value, onChange, inherit }: { value: string | null; onChange: (value: string | null) => void; inherit?: string }) {
  const custom = isCustomUpcomingLength(value)
  const [n, unit] = custom && value ? value.split('-') : ['2', 'month']
  const items = [
    ...(inherit ? [{ id: 'inherit', label: `Budget setting (${upcomingLabel(inherit)})` }] : []),
    ...UPCOMING_LENGTH_PRESET_VALUES.map((v) => ({ id: v as string, label: upcomingLabel(v) })),
    { id: 'custom', label: 'Custom length' },
  ]
  return (
    <div className={styles.length}>
      <Select aria-label="Upcoming length" items={items} value={custom ? 'custom' : (value ?? 'inherit')} onChange={(v) => onChange(v === 'inherit' ? null : v === 'custom' ? '2-month' : v)} />
      {custom && (
        <>
          <TextField aria-label="Number" type="number" className={styles.number} value={n} onChange={(t) => onChange(`${Math.max(1, Math.floor(Number(t)) || 1)}-${unit}`)} />
          <Select aria-label="Unit" items={unitItems} value={(unit ?? 'day') as UpcomingUnit} onChange={(u) => onChange(`${n}-${u}`)} />
        </>
      )}
    </div>
  )
}

function UpcomingLength({ value }: { value: string }) {
  return (
    <PopoverTrigger>
      <Button><Icon name="eye" size={16} />Upcoming: {upcomingLabel(value)}</Button>
      <Popover aria-label="Upcoming length" placement="bottom end">
        <div className={styles.lengthPop}>
          <b>Upcoming length</b>
          <p>How far ahead a schedule counts as upcoming and shows in its account before it is due.</p>
          <UpcomingLengthSelect value={value} onChange={(v) => void mutate('preferences/save', { id: 'upcomingScheduledTransactionLength', value: v ?? undefined }).catch(() => {})} />
        </div>
      </Popover>
    </PopoverTrigger>
  )
}
