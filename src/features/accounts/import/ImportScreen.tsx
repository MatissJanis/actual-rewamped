import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useParams } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { undo, useAccounts, useCategories, usePrefs } from '../../../data'
import type { Account } from '../../../data'
import { date as formatDate, dateShort, money } from '../../../format'
import { BackLink, Button, Checkbox, ColumnHeader, DateInput, EmptyState, Icon, Menu, MenuItem, MenuTrigger, PageHeader, Pane, Select, Skeleton, Stats, Switch, Table, TableCell, TableHeader, TableRow, TextField, cardAccent, cx, notify, toast, useAccent, useGo } from '../../../ui'
import styles from './Import.module.css'
import { ACCEPT, commit, defaultChoice, initialSettings, parseFile, parseKey, preview, resolve, savePrefs, sniff, takePendingFile } from './flow'
import type { Choice, Fate, Settings } from './flow'
import { buildRow, dateFormats, fileType, hasParsedDates } from './parse'
import type { Built, FileType, Mapping, MappingField } from './parse'

const ROW_H = 50
const typeNames: Record<FileType, string> = { csv: 'CSV', qif: 'QIF', ofx: 'OFX', qfx: 'QFX', xml: 'CAMT' }
const delimiters = [{ id: ',', label: 'Comma  ,' }, { id: ';', label: 'Semicolon  ;' }, { id: '\t', label: 'Tab' }, { id: '|', label: 'Pipe  |' }, { id: '~', label: 'Tilde  ~' }]
const encodings = [{ id: 'auto', label: 'Detect' }, { id: 'utf-8', label: 'UTF-8' }, { id: 'utf-16le', label: 'UTF-16 LE' }, { id: 'utf-16be', label: 'UTF-16 BE' }, { id: 'windows-1252', label: 'Windows-1252' }, { id: 'windows-1250', label: 'Windows-1250' }, { id: 'iso-8859-2', label: 'ISO-8859-2' }]

// Each derived list is a new array; numbering them gives a query a key that changes exactly when the list does.
const stamps = new WeakMap<object, number>()
let stamped = 0
const stamp = (o: object) => stamps.get(o) ?? (stamps.set(o, ++stamped), stamped)

/** `/accounts/:id/import`: pick or drop a file, see what every row will do, then import. */
export function ImportScreen() {
  const { id } = useParams()
  const { data: accounts } = useAccounts()
  const account = accounts?.find((a) => a.id === id)
  useAccent(account ? cardAccent(account.color) : undefined)
  const [file, setFile] = useState<File | null>(() => (id ? takePendingFile(id) : null))

  if (accounts && !account) return <Pane main><EmptyState icon="accounts" title="That account is gone">Pick another from the panel on the left.</EmptyState></Pane>
  if (!account) return <Pane main>{null}</Pane>
  if (account.closed) return <Pane main><EmptyState icon="lock" title={`${account.name} is closed`}>Reopen the account to import into it.</EmptyState></Pane>
  if (!file) return <PickFile account={account} onFile={setFile} />
  return <Flow key={stamp(file)} account={account} file={file} onFile={setFile} />
}

function FileButton({ onFile, children, variant }: { onFile: (f: File) => void; children: ReactNode; variant?: 'accent' | 'ghost' }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
      <Button variant={variant} onPress={() => input.current?.click()}>{children}</Button>
    </>
  )
}

function Header({ account, title, children }: { account: Account; title: string; children?: ReactNode }) {
  return (
    <PageHeader
      kicker={<BackLink to={`/accounts/${account.id}`}>{account.name}</BackLink>}
      title={title}
    >
      {children}
    </PageHeader>
  )
}

function PickFile({ account, onFile }: { account: Account; onFile: (f: File) => void }) {
  const [over, setOver] = useState(false)
  return (
    <>
      <Header account={account} title="Import">Bring a statement from your bank into {account.name}. Nothing is saved until you have seen every row.</Header>
      <Pane main>
        <div
          className={cx(styles.drop, over && styles.over)}
          onDragOver={(e) => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f) }}
        >
          <EmptyState icon="upload" title="Drop a bank file here" action={<FileButton variant="accent" onFile={onFile}>Choose a file</FileButton>}>
            OFX, QFX, QIF, CAMT (.xml), CSV or TSV. You will see what is new, what matches a transaction you already have, and what was imported before.
          </EmptyState>
        </div>
      </Pane>
    </>
  )
}

const things = (n: number) => (n === 1 ? '1 transaction' : `${n.toLocaleString()} transactions`)

function Flow({ account, file, onFile }: { account: Account; file: File; onFile: (f: File | null) => void }) {
  const go = useGo()
  const type = fileType(file.name)
  const { data: prefs } = usePrefs()
  const { data: categories } = useCategories()
  const [s, setS] = useState<Settings | null>(null)
  const [overrides, setOverrides] = useState<ReadonlyMap<string, Choice>>(new Map())
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<Settings>) => setS((prev) => prev && { ...prev, ...patch })

  // Start from what this account used last time. Once, so a pref saved elsewhere cannot reset the form mid-way.
  const started = useRef(false)
  useEffect(() => {
    if (!prefs || !type || started.current) return
    started.current = true
    void sniff(file).then((d) => setS(initialSettings(prefs, account.id, type, file.name, d)))
  }, [prefs, type, file, account.id])

  const parsed = useQuery({
    queryKey: ['import-parse', stamp(file), type && s ? parseKey(type, s) : null],
    queryFn: () => parseFile(file, type!, s!),
    enabled: !!type && !!s,
    placeholderData: keepPreviousData,
  })
  const rows = parsed.data
  const r = useMemo(() => (type && s && rows ? resolve(type, s, rows) : null), [type, s, rows])

  const categoryIds = useMemo(() => new Map((categories?.list ?? []).map((c) => [c.name, c.id])), [categories])
  const categoryNames = useMemo(() => new Map((categories?.list ?? []).map((c) => [c.id, c.name])), [categories])
  // Newest first, as Actual feeds them to reconciliation; rows that cannot be read float to the top where they are seen.
  const built = useMemo(() => {
    if (!type || !s || !rows || !r) return []
    const o = { type, mapping: r.mapping, dateFormat: r.dateFormat, splitMode: r.splitMode, inOutMode: s.inOutMode, outValue: s.outValue, flipAmount: s.flipAmount, multiplier: s.multiplier, importNotes: s.importNotes, cleared: s.cleared }
    return rows.map((raw, i) => buildRow(raw, String(i), o, categoryIds)).sort((a, b) => (a.problem ? (b.problem ? 0 : -1) : b.problem ? 1 : a.date! < b.date! ? 1 : a.date === b.date ? 0 : -1))
  }, [type, s, rows, r, categoryIds])
  const startDate = s?.startDate ?? null
  const eligible = useMemo(() => built.filter((b) => !b.problem && (!startDate || b.date! >= startDate)), [built, startDate])

  const reconcile = !!s?.reconcile
  const fatesQuery = useQuery({
    queryKey: ['import-preview', account.id, stamp(eligible), s?.reimportDeleted, s?.cleared],
    queryFn: () => preview(account.id, eligible, s!),
    enabled: reconcile && eligible.length > 0,
    placeholderData: keepPreviousData,
  })
  const fates = reconcile ? fatesQuery.data : undefined
  const checking = reconcile && eligible.length > 0 && (fatesQuery.isPending || fatesQuery.isPlaceholderData)
  const included = useMemo(() => new Set(eligible.map((b) => b.key)), [eligible])

  const fateOf = (b: Built): Fate => (reconcile ? (fates?.get(b.key) ?? { kind: 'new' }) : { kind: 'new' })
  /** The user's pick where it makes sense for what the row is, else the default for it. */
  function choiceOf(b: Built): Choice {
    if (!included.has(b.key)) return 'skip'
    const fate = fateOf(b)
    if (fate.kind === 'deleted') return 'skip'
    const mine = overrides.get(b.key)
    if (!mine) return defaultChoice(fate)
    if (mine === 'skip') return 'skip'
    return fate.kind === 'new' ? 'import' : fate.kind === 'duplicate' ? 'add' : mine === 'import' ? 'merge' : mine
  }
  const choose = (keys: string[], c: Choice | null) =>
    setOverrides((prev) => {
      const next = new Map(prev)
      for (const k of keys) if (c) next.set(k, c); else next.delete(k)
      return next
    })

  const tally = { add: 0, merge: 0, duplicate: 0, sum: 0, problems: built.filter((b) => b.problem).length }
  const selectable: string[] = []
  for (const b of eligible) {
    const c = choiceOf(b)
    if (fateOf(b).kind !== 'deleted') selectable.push(b.key)
    if (c === 'import' || c === 'add') { tally.add++; tally.sum += b.amount! }
    else if (c === 'merge') tally.merge++
    if (fateOf(b).kind === 'duplicate') tally.duplicate++
  }
  const going = tally.add + tally.merge

  async function run() {
    if (!s || !type || !r || !prefs) return
    setBusy(true)
    try {
      // prefs first, so the import itself is the newest step in the undo history
      await savePrefs(prefs, account.id, type, s, r)
      const choices = new Map(eligible.map((b) => [b.key, choiceOf(b)]))
      const res = await commit(account.id, eligible, choices, fates ?? new Map(), s)
      const skipped = built.length - going
      const parts = [`${res.added} added`, `${res.updated} updated`, `${skipped} skipped`]
      notify({ id: 'import-result', title: `Imported ${file.name} into ${account.name}`, message: `${parts.join(', ')}.`, action: res.added || res.updated ? { label: 'Undo import', run: undo } : undefined })
      go(`/accounts/${account.id}`)
    } catch (e) {
      if (e instanceof Error && e.message) toast(e.message, { tone: 'error' })
      setBusy(false)
    }
  }

  // ---- states before there is anything to show ----
  if (!type) {
    return (
      <>
        <Header account={account} title="Import" />
        <Pane main><EmptyState icon="warn" title={`${file.name} is not a file Actual can read`} action={<FileButton variant="accent" onFile={onFile}>Choose another file</FileButton>}>Use OFX, QFX, QIF, CAMT (.xml), CSV or TSV. Most banks offer at least one of them under "download" or "export".</EmptyState></Pane>
      </>
    )
  }
  if (parsed.isError) {
    return (
      <>
        <Header account={account} title="Import" />
        <Pane main><EmptyState icon="warn" title={`${file.name} could not be read`} action={<FileButton variant="accent" onFile={onFile}>Choose another file</FileButton>}>{parsed.error instanceof Error ? parsed.error.message : 'The file does not look like the format its name says.'}</EmptyState></Pane>
      </>
    )
  }
  if (!s || !rows || !r) {
    return (
      <>
        <Header account={account} title="Import" />
        <Pane main padded><Skeleton height={ROW_H} /><Skeleton height={ROW_H} /><Skeleton height={ROW_H} /></Pane>
      </>
    )
  }

  const mapping = r.mapping
  const setMapping = (patch: Partial<Mapping>) => mapping && set({ mapping: { ...mapping, ...patch } })
  const columnItems = [{ id: '', label: 'Not in this file' }, ...r.columns.map((c) => ({ id: c, label: s.hasHeaderRow ? c : `Column ${Number(c) + 1}: ${String(rows[0]?.[c] ?? '').slice(0, 24)}` }))]
  const column = (field: MappingField, label: string) => (
    <Select key={field} label={label} items={columnItems} value={mapping?.[field] ?? ''} onChange={(c) => setMapping({ [field]: c || null })} />
  )
  const toggleSplit = (on: boolean) => {
    if (!mapping) return
    set({ splitMode: on, mapping: on ? { ...mapping, amount: null, outflow: mapping.outflow ?? mapping.amount, inflow: mapping.inflow } : { ...mapping, amount: mapping.amount ?? mapping.outflow ?? mapping.inflow, outflow: null, inflow: null } })
  }
  const firstDate = built.find((b) => !b.problem)

  return (
    <>
      <Header account={account} title="Import">
        <Stats
          items={[
            { label: 'Importing', main: true, value: going.toLocaleString() },
            { label: 'New', value: tally.add.toLocaleString() },
            ...(reconcile ? [{ label: 'Matched', value: tally.merge.toLocaleString() }, { label: 'Duplicates', value: tally.duplicate.toLocaleString() }] : []),
            { label: 'Net', negative: tally.sum < 0, value: <span data-money="">{money(tally.sum, { sign: true })}</span> },
          ]}
        />
      </Header>
      <div className={styles.layout}>
        <Pane main className={styles.preview}>
          <div className={styles.fileBar}>
            <span className={styles.fileTile}><Icon name="files" size={18} /></span>
            <span className={styles.fileName}><b>{file.name}</b><span>{typeNames[type]} · {built.length === 1 ? '1 row' : `${built.length.toLocaleString()} rows`}</span></span>
            <span className={styles.spacer} />
            <FileButton onFile={onFile}>Change file</FileButton>
            <Button variant="quiet" onPress={() => go(`/accounts/${account.id}`)}>Cancel</Button>
            <Button variant="accent" isDisabled={going === 0 || checking} isPending={busy} onPress={() => void run()}>
              {checking ? 'Checking for matches' : going === 0 ? 'Nothing to import' : `Import ${things(going)}`}
            </Button>
          </div>
          {tally.problems > 0 && (
            <p className={styles.problem} role="alert">
              <Icon name="warn" size={16} />
              <span>{tally.problems === built.length ? 'No row could be read with these settings.' : `${tally.problems} of ${built.length} rows cannot be read and will be left out.`} Check the columns, the date format and the lines to skip.</span>
            </p>
          )}
          {r.ambiguousDates && firstDate && (
            <p className={styles.note}>
              <Icon name="calendar" size={16} />
              <span>These dates fit more than one format. Reading <b>{firstDate.rawDate}</b> as <b>{formatDate(firstDate.date!)}</b>. If that is wrong, change the date format.</span>
            </p>
          )}
          {built.length === 0 ? (
            <EmptyState icon="search" title="No transactions in this file">{type === 'csv' ? 'Try another delimiter, or turn off the header row if the file starts with data.' : 'The file was read, but it holds no transactions.'}</EmptyState>
          ) : (
            <Rows
              built={built}
              included={included}
              reconcile={reconcile}
              checking={checking}
              fateOf={fateOf}
              choiceOf={choiceOf}
              choose={choose}
              categoryNames={categoryNames}
              all={{ total: selectable.length, chosen: going, toggle: () => choose(selectable, going > 0 ? 'skip' : null) }}
            />
          )}
        </Pane>

        <Pane className={styles.options} aria-label="Import options">
          <div className={styles.scroll}>
            {type === 'csv' && mapping && (
              <>
                <section className={styles.group}>
                  <h2>Columns</h2>
                  {column('date', 'Date')}
                  {column('payee', 'Payee')}
                  {column('notes', 'Notes')}
                  {column('category', 'Category')}
                  {r.splitMode && !s.inOutMode ? <>{column('outflow', 'Money out')}{column('inflow', 'Money in')}</> : column('amount', 'Amount')}
                  {s.inOutMode && column('inOut', 'In / out marker')}
                </section>
                <section className={styles.group}>
                  <h2>File layout</h2>
                  <Select label="Delimiter" items={delimiters} value={s.delimiter} onChange={(delimiter) => set({ delimiter, mapping: null, splitMode: null })} />
                  <Select label="Encoding" items={encodings} value={s.encoding} onChange={(encoding) => set({ encoding })} />
                  <Switch isSelected={s.hasHeaderRow} onChange={(hasHeaderRow) => set({ hasHeaderRow, mapping: null, splitMode: null })}>First row is a header</Switch>
                  <div className={styles.pair}>
                    <TextField label="Skip lines at start" type="number" inputMode="numeric" value={String(s.skipStartLines)} onChange={(v) => set({ skipStartLines: Math.abs(parseInt(v, 10) || 0), mapping: null, splitMode: null })} />
                    <TextField label="Skip lines at end" type="number" inputMode="numeric" value={String(s.skipEndLines)} onChange={(v) => set({ skipEndLines: Math.abs(parseInt(v, 10) || 0) })} />
                  </div>
                </section>
              </>
            )}

            {!hasParsedDates(type) && (
              <section className={styles.group}>
                <h2>Dates and amounts</h2>
                <Select label="Date format" items={dateFormats.map((f) => ({ id: f.id, label: f.label }))} value={r.dateFormat} onChange={(dateFormat) => set({ dateFormat })} />
                <Switch isSelected={s.flipAmount} onChange={(flipAmount) => set({ flipAmount })}>Flip amounts (in becomes out)</Switch>
                {type === 'csv' && (
                  <>
                    <Switch isSelected={r.splitMode} onChange={toggleSplit}>Money in and out are separate columns</Switch>
                    <Switch isSelected={s.inOutMode} onChange={(inOutMode) => set({ inOutMode })}>A column says if it is in or out</Switch>
                    {s.inOutMode && <TextField label="Value that means money out" placeholder="Debit" value={s.outValue} onChange={(outValue) => set({ outValue })} autoComplete="off" />}
                  </>
                )}
                <TextField label="Multiply amounts by" placeholder="1" inputMode="decimal" value={s.multiplier} onChange={(v) => (!v || /^\d+(\.\d{0,4})?$/.test(v)) && set({ multiplier: v })} autoComplete="off" />
              </section>
            )}

            <section className={styles.group}>
              <h2>Matching</h2>
              <Switch isSelected={s.reconcile} onChange={(on) => set({ reconcile: on })}>Match against existing transactions</Switch>
              {s.reconcile && <Switch isSelected={s.reimportDeleted} onChange={(reimportDeleted) => set({ reimportDeleted })}>Bring back ones I deleted</Switch>}
              <Switch isSelected={s.cleared} onChange={(cleared) => set({ cleared })}>Mark as cleared</Switch>
              <Switch isSelected={s.importNotes} onChange={(importNotes) => set({ importNotes })}>Import notes</Switch>
              {(type === 'ofx' || type === 'qfx') && <Switch isSelected={s.fallbackMissingPayeeToMemo} onChange={(v) => set({ fallbackMissingPayeeToMemo: v })}>Use the memo when the payee is empty</Switch>}
              {type !== 'csv' && <Switch isSelected={s.swapPayeeAndMemo} onChange={(swapPayeeAndMemo) => set({ swapPayeeAndMemo })}>Swap payee and memo</Switch>}
              <div className={styles.since}>
                <DateInput label="Only on or after" value={s.startDate} onChange={(startDate) => set({ startDate })} />
                {s.startDate && <Button variant="quiet" size="sm" onPress={() => set({ startDate: null })}>Clear</Button>}
              </div>
            </section>
          </div>
        </Pane>
      </div>
    </>
  )
}

type RowsProps = {
  built: Built[]
  included: Set<string>
  reconcile: boolean
  checking: boolean
  fateOf: (b: Built) => Fate
  choiceOf: (b: Built) => Choice
  choose: (keys: string[], c: Choice | null) => void
  categoryNames: Map<string, string>
  all: { total: number; chosen: number; toggle: () => void }
}

/** The live preview: every row of the file as the transaction it will become, and what happens to it. */
function Rows({ built, included, reconcile, checking, fateOf, choiceOf, choose, categoryNames, all }: RowsProps) {
  const list = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState(0)
  useLayoutEffect(() => {
    const measure = () => list.current && setOffset(list.current.getBoundingClientRect().top + window.scrollY)
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  })
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual hands out fresh functions each render; nothing here memoises on them
  const virtual = useWindowVirtualizer({ count: built.length, estimateSize: () => ROW_H, overscan: 12, scrollMargin: offset })

  return (
    <Table aria-label="Transactions in the file" columns="28px 80px minmax(110px, 1.5fr) minmax(50px, 0.9fr) minmax(70px, 0.6fr) 100px minmax(120px, 1.2fr)" className={styles.table}>
      <TableHeader>
        <div role="columnheader"><Checkbox aria-label="Import every row" isSelected={all.total > 0 && all.chosen === all.total} isIndeterminate={all.chosen > 0 && all.chosen < all.total} isDisabled={all.total === 0} onChange={all.toggle} /></div>
        <ColumnHeader>Date</ColumnHeader>
        <ColumnHeader>Payee</ColumnHeader>
        <ColumnHeader>Notes</ColumnHeader>
        <ColumnHeader>Category</ColumnHeader>
        <ColumnHeader numeric>Amount</ColumnHeader>
        <ColumnHeader>What happens</ColumnHeader>
      </TableHeader>
      <div role="rowgroup" ref={list} className={styles.list} style={{ height: virtual.getTotalSize() }}>
        {virtual.getVirtualItems().map((item) => {
          const b = built[item.index]
          const fate = fateOf(b)
          const choice = choiceOf(b)
          const locked = !!b.problem || !included.has(b.key) || fate.kind === 'deleted'
          const off = choice === 'skip'
          return (
            <TableRow key={b.key} className={cx(styles.row, off && styles.off)} style={{ transform: `translateY(${item.start - offset}px)` }}>
              <div role="cell">
                <Checkbox aria-label={`Import ${b.payee ?? 'row'} ${b.rawDate}`} isSelected={!off} isDisabled={locked} onChange={(on) => choose([b.key], on ? (fate.kind === 'duplicate' ? 'add' : null) : 'skip')} />
              </div>
              <TableCell muted title={b.rawDate}>{b.date ? dateShort(b.date) + (b.date.slice(0, 4) === String(new Date().getFullYear()) ? '' : ` ${b.date.slice(2, 4)}`) : b.rawDate || 'No date'}</TableCell>
              <TableCell strong title={b.payee ?? undefined}>{b.payee}</TableCell>
              <TableCell muted title={b.notes ?? undefined}>{b.notes}</TableCell>
              <TableCell muted title={b.categoryName ?? undefined}>{b.category ? categoryNames.get(b.category) : b.categoryName && <span className={styles.unknown} title={`No category is called "${b.categoryName}", so it stays uncategorised`}>{b.categoryName}</span>}</TableCell>
              <TableCell numeric className={b.amount !== null && b.amount > 0 ? styles.in : undefined} data-money="">{b.amount === null ? '' : money(b.amount, { sign: b.amount > 0 })}</TableCell>
              <div role="cell" className={styles.fate}>
                {b.problem ? <span className={cx(styles.chip, styles.bad)} title={b.problem}><Icon name="warn" size={13} />{b.date === null ? 'Date not readable' : b.problem}</span>
                : !included.has(b.key) ? <span className={styles.chip}>Before your start date</span>
                : checking ? <span className={styles.chip}>Checking</span>
                : <FateChip b={b} fate={fate} choice={choice} reconcile={reconcile} choose={(c) => choose([b.key], c)} />}
              </div>
            </TableRow>
          )
        })}
      </div>
    </Table>
  )
}

function FateChip({ b, fate, choice, reconcile, choose }: { b: Built; fate: Fate; choice: Choice; reconcile: boolean; choose: (c: Choice | null) => void }) {
  if (fate.kind === 'deleted') return <span className={styles.chip} title="One of your rules deletes this transaction on import">A rule deletes it</span>
  if (fate.kind === 'new') return <span className={cx(styles.chip, choice !== 'skip' && styles.new)}>{choice === 'skip' ? 'Skipped' : reconcile ? 'New' : 'Add'}</span>
  const m = fate.kind === 'match' ? fate.match : null
  const where = m ? `${dateShort(m.date)}${m.payee_name ? `, ${m.payee_name}` : ''}` : ''
  const label = choice === 'add' ? 'Add as new' : choice === 'skip' ? (m ? 'Skipped' : 'Already imported') : `Merge into ${where}`
  return (
    <MenuTrigger>
      <Button variant="quiet" size="sm" className={cx(styles.chip, styles.pick, choice === 'merge' && styles.match, choice === 'add' && styles.new)} aria-label={`${b.payee ?? 'Row'}: ${label}. Change`}>
        <span className={styles.chipText}>{label}</span><Icon name="down" size={12} />
      </Button>
      <Menu placement="bottom end">
        {m && <MenuItem icon="merge" hint={where} onAction={() => choose('merge')}>Merge into existing</MenuItem>}
        <MenuItem icon="plus" onAction={() => choose('add')}>Add as a new transaction</MenuItem>
        <MenuItem icon="close" onAction={() => choose('skip')}>{m ? 'Skip' : 'Skip, it is already there'}</MenuItem>
      </Menu>
    </MenuTrigger>
  )
}
