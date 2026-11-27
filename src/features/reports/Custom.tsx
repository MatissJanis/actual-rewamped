import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import type { CustomReportEntity, CustomReportWidget } from '@actual-app/core/types/models'
import { mutate, usePrefs } from '../../data'
import { date, money } from '../../format'
import { Button, ColumnHeader, DateInput, Icon, Link, Meter, Pane, Popover, PopoverTrigger, Select, Skeleton, Switch, Table, TableCell, TableHeader, TableRow, confirm, groupColor, toast, useGo } from '../../ui'
import { Donut, Legend, XYChart } from './charts'
import { customReport, dateBetween, defaultReport, drill, reportOptions, reportWidgets, trend, useEarliest, usePages, useReport, useSavedReports } from './data'
import type { Bucket, Conditions, ReportData, ReportGroup } from './data'
import { Filters, Missing, Rename, ReportHeader, Segmented } from './parts'
import styles from './parts.module.css'

type Report = CustomReportEntity
const splitLabels: Record<string, string> = { Category: 'category', Group: 'group', CategoryGroup: 'category and group', Payee: 'payee', Account: 'account', Tag: 'tag', Interval: 'interval' }
const balanceNames: Record<string, string> = { Payment: 'Payments', Deposit: 'Deposits', Net: 'Net', 'Net Payment': 'Net payments', 'Net Deposit': 'Net deposits', Budgeted: 'Budgeted' }

function useCustom(report: Report | null | undefined) {
  const { data: earliest } = useEarliest()
  const { data: prefs } = usePrefs()
  return useReport('custom', { report, earliest, firstDow: prefs?.firstDayOfWeekIdx }, (a) => customReport(a.report!, a.earliest, a.firstDow), !!report)
}

/** At most eight series: the seven largest keep their own colour (which follows the entity, not its rank), the rest fold into "Other". */
function fold(groups: ReportGroup[], flip: number) {
  const keep = new Set(groups.toSorted((a, b) => Math.abs(b.total) - Math.abs(a.total)).slice(0, groups.length > 8 ? 7 : 8))
  const top = groups.filter((g) => keep.has(g)).map((g) => ({ ...g, color: groupColor(g.hue), total: g.total * flip, values: g.values.map((v) => v * flip) }))
  const rest = groups.filter((g) => !keep.has(g))
  if (!rest.length) return top
  return [...top, { id: 'folded', name: `Other (${rest.length})`, color: 'var(--ink-3)', hue: 0, filter: [] as Conditions, total: rest.reduce((a, g) => a + g.total, 0) * flip, values: rest[0].values.map((_, i) => rest.reduce((a, g) => a + g.values[i], 0) * flip) }]
}

/** A custom report drawn as its chosen chart. `compact` is the dashboard card. */
export function ReportView({ report, data, compact }: { report: Report; data: ReportData; compact?: boolean }) {
  const go = useGo()
  const byTime = report.groupBy === 'Interval'
  const within = (b?: Bucket) => dateBetween(b && b.start > data.start ? b.start : data.start, b && b.end < data.end ? b.end : data.end)
  const open = (filter: Conditions, b?: Bucket) => go(drill([...filter, ...within(b)]))
  const { flip } = data
  const top = fold(data.groups, flip)
  const labels = data.buckets.map((b) => b.label)
  const titles = data.buckets.map((b) => b.title)
  const sized = data.totals.map((v) => v * flip)
  const what = `${report.balanceType} by ${splitLabels[report.groupBy] ?? report.groupBy}`
  const graph = report.graphType
  const trendLine = report.showTrendLines && data.buckets.length > 2 ? [{ name: 'Trend', color: 'var(--ink-3)', dashed: true, values: trend(sized) }] : []

  if (!data.groups.length) return <p className={styles.quiet}>Nothing matches this report between {date(data.start)} and {date(data.end)}.</p>

  if (graph === 'TableGraph') {
    const time = report.mode === 'time'
    const cols = `minmax(150px, 1.6fr) ${time ? `repeat(${data.buckets.length}, minmax(96px, 1fr)) ` : ''}minmax(104px, 1fr)${time ? '' : ' 72px'}`
    return (
      <div className={styles.scrollX}>
        <Table columns={cols} aria-label={what} className={styles.flush} style={{ minWidth: time ? 260 + data.buckets.length * 112 : undefined }}>
          <TableHeader>
            <ColumnHeader>{splitLabels[report.groupBy] ?? report.groupBy}</ColumnHeader>
            {time && data.buckets.map((b) => <ColumnHeader key={b.key} numeric>{b.label}</ColumnHeader>)}
            <ColumnHeader numeric>Total</ColumnHeader>
            {!time && <ColumnHeader numeric>Share</ColumnHeader>}
          </TableHeader>
          {(byTime && !time ? data.buckets.map((b, i) => ({ id: b.key, name: b.title, total: data.totals[i], values: [] as number[], filter: data.common, bucket: b })) : data.groups.map((g) => ({ ...g, name: g.parent && report.groupBy === 'CategoryGroup' ? `${g.parent.name} · ${g.name}` : g.name, bucket: undefined }))).map((g) => (
            <TableRow key={g.id} tabIndex={0} onClick={() => open(g.filter, g.bucket)} onKeyDown={(e) => e.key === 'Enter' && open(g.filter, g.bucket)}>
              <TableCell strong>{g.name}</TableCell>
              {time && g.values.map((v, i) => <TableCell data-money="" key={i} numeric muted>{v ? money(v) : ''}</TableCell>)}
              <TableCell data-money="" numeric strong>{money(g.total)}</TableCell>
              {!time && <TableCell numeric muted>{data.total ? `${Math.round((g.total / data.total) * 100)}%` : ''}</TableCell>}
            </TableRow>
          ))}
          <TableRow className={styles.totalRow}>
            <TableCell strong>Total</TableCell>
            {time && data.totals.map((v, i) => <TableCell data-money="" key={i} numeric strong>{money(v)}</TableCell>)}
            <TableCell data-money="" numeric strong>{money(data.total)}</TableCell>
            {!time && <TableCell />}
          </TableRow>
        </Table>
      </div>
    )
  }

  if (graph === 'DonutGraph') {
    const slices = byTime ? data.buckets.map((b, i) => ({ id: b.key, name: b.title, value: sized[i], color: groupColor(i) })).filter((s) => s.value).slice(-8) : top.map((g) => ({ id: g.id, name: g.name, value: g.total, color: g.color }))
    // category + group: the groups as an inner ring, the categories around them in the same order
    // (while a changed report is still loading, the previous split's data is on screen: it has no parents)
    const nested = report.groupBy === 'CategoryGroup' && data.groups.every((g) => g.parent)
    const parents = nested ? [...new Map(data.groups.map((g) => [g.parent!.id, g.parent!])).values()].map((p) => ({ id: p.id, name: p.name, color: groupColor(p.hue), value: data.groups.filter((g) => g.parent!.id === p.id).reduce((a, g) => a + g.total, 0) * flip })) : undefined
    const outer = nested ? parents!.flatMap((p) => data.groups.filter((g) => g.parent!.id === p.id).map((g, i) => ({ id: g.id, name: g.name, value: g.total * flip, color: `color-mix(in oklab, ${p.color} ${Math.max(45, 100 - i * 12)}%, var(--surface))` }))) : slices
    return (
      <Donut
        aria-label={`${what}: ${outer.slice(0, 12).map((s) => `${s.name} ${money(s.value)}`).join(', ')}`}
        slices={outer}
        inner={parents}
        rows={compact ? 4 : undefined}
        onSelect={(id) => (byTime ? open(data.common, data.buckets.find((b) => b.key === id)) : open(data.groups.find((g) => g.id === id)?.filter ?? data.common))}
      />
    )
  }

  // one series over time: the "Interval" split, or the area chart
  if (byTime || graph === 'AreaGraph') {
    return (
      <XYChart
        aria-label={`${what}: ${money(data.total)} in total. Use the arrow keys to inspect each interval.`}
        labels={labels}
        titles={titles}
        bare={compact}
        series={[{ name: balanceNames[report.balanceType] ?? report.balanceType, color: 'var(--accent)', type: graph === 'AreaGraph' || graph === 'LineGraph' ? 'area' : 'bar', values: sized }, ...trendLine]}
        onSelect={(i) => open(data.common, data.buckets[i])}
      />
    )
  }

  if (graph === 'StackedBarGraph' || graph === 'LineGraph') {
    const series = [...top.map((g) => ({ name: g.name, color: g.color, type: graph === 'LineGraph' ? ('line' as const) : ('bar' as const), values: g.values })), ...trendLine]
    return (
      <div className={styles.withLegend}>
        <div className={styles.grow}>
          <XYChart aria-label={`${what} over time: ${money(data.total)} in total. Use the arrow keys to inspect each interval.`} labels={labels} titles={titles} bare={compact} stacked series={series} onSelect={(i) => open(data.common, data.buckets[i])} />
        </div>
        {!compact && <Legend items={series} />}
      </div>
    )
  }

  // totals per group: a ranked list reads better than a row of bars with tilted names
  const shown = compact ? data.groups.slice(0, 5) : data.groups
  const max = Math.max(1, ...data.groups.map((g) => Math.abs(g.total)))
  return (
    <ul className={styles.barList} data-columns={(!compact && shown.length > 8) || undefined}>
      {shown.map((g) => (
        <li key={g.id}>
          <button type="button" onClick={() => open(g.filter)}>
            <span>{g.name}</span>
            <em data-money="">{money(g.total * flip)}</em>
            <Meter value={Math.abs(g.total) / max} color={g.total * flip < 0 ? 'var(--ink-3)' : compact ? 'var(--accent)' : groupColor(g.hue)} />
          </button>
        </li>
      ))}
    </ul>
  )
}

export function CustomCard({ widget }: { widget: CustomReportWidget }) {
  const { data: saved } = useSavedReports()
  const report = saved?.find((r) => r.id === widget.meta.id)
  const { data } = useCustom(report)
  if (saved && !report) return <p className={styles.quiet}>This report was deleted. Remove the card, or build a new report.</p>
  if (!report || !data) return <Skeleton />
  return <ReportView report={report} data={data} compact />
}

// ---------------------------------------------------------------- builder

const balanceLabels: Record<string, string> = { Payment: 'payments', Deposit: 'deposits', Net: 'the net', 'Net Payment': 'net payments', 'Net Deposit': 'net deposits', Budgeted: 'budgeted amounts' }
const options = [
  ['showEmpty', 'Show empty rows'],
  ['showOffBudget', 'Include off budget accounts'],
  ['showHiddenCategories', 'Include hidden categories'],
  ['showUncategorized', 'Include uncategorized'],
  ['includeCurrentInterval', 'Include the current period'],
  ['trimIntervals', 'Trim empty periods at the ends'],
  ['showTrendLines', 'Show a trend line'],
] as const

/** Keep a report inside what Actual allows: each mode has its chart types, the area chart is over time, a donut cannot show a net. */
function settle(r: Report, changed: Partial<Report>): Report {
  const mode = r.mode === 'time' ? 'time' : 'total'
  if (!reportOptions.graphs[mode].some((g) => g.id === r.graphType)) r = { ...r, graphType: mode === 'time' ? 'StackedBarGraph' : 'BarGraph' }
  if (r.graphType === 'AreaGraph' && r.groupBy !== 'Interval') r = changed.graphType ? { ...r, groupBy: 'Interval' } : { ...r, graphType: 'BarGraph' }
  if (r.graphType === 'DonutGraph' && r.balanceType === 'Net') r = changed.graphType ? { ...r, balanceType: 'Payment' } : { ...r, graphType: 'BarGraph' }
  // the two-ring split only exists as a donut; budgets only exist per category
  if (r.groupBy === 'CategoryGroup' && r.graphType !== 'DonutGraph') r = changed.groupBy ? { ...r, mode: 'total', graphType: 'DonutGraph', balanceType: r.balanceType === 'Net' ? 'Payment' : r.balanceType } : { ...r, groupBy: 'Category' }
  if (r.balanceType === 'Budgeted' && ['Payee', 'Account', 'Tag'].includes(r.groupBy)) r = changed.balanceType ? { ...r, groupBy: 'Category' } : { ...r, balanceType: 'Payment' }
  return r
}

/** Build, save, rename and delete a custom report (`/reports/custom/new` or `/reports/custom/:id`). */
export function CustomScreen() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { data: saved } = useSavedReports()
  const { data: pages } = usePages()
  const go = useGo()
  const existing = saved?.find((r) => r.id === id)
  const [fresh] = useState(defaultReport)
  const [draft, setDraft] = useState<Report | null>(null)
  const report = draft ?? existing ?? (id === 'new' ? fresh : null)
  const { data } = useCustom(report)

  if (!report) return saved ? <Missing /> : null
  const set = (patch: Partial<Report>) => setDraft(settle({ ...report, ...patch }, patch))
  const dirty = !!draft || !existing
  const overTime = report.mode === 'time' || report.groupBy === 'Interval'

  async function save(name = report!.name) {
    const body = { ...report!, name, startDate: data?.start ?? report!.startDate, endDate: data?.end ?? report!.endDate }
    if (existing) {
      await mutate('report/update', body)
      setDraft(null)
      toast('Report saved')
      return
    }
    const newId = await mutate('report/create', body)
    const page = params.get('page') ?? pages?.[0]?.id
    if (page) await mutate('dashboard-add-widget', { type: 'custom-report', width: 4, height: 2, meta: { id: newId }, dashboard_page_id: page })
    setDraft(null)
    toast('Report saved and added to the dashboard')
    go(`/reports/custom/${newId}`)
  }
  async function remove() {
    if (!(await confirm({ title: `Delete ${existing!.name}?`, body: 'The report and its dashboard cards are removed.', confirmLabel: 'Delete report', danger: true }))) return
    for (const card of await reportWidgets(existing!.id)) await mutate('dashboard-remove-widget', card.id)
    await mutate('report/delete', existing!.id)
    go('/reports')
  }

  return (
    <>
      <ReportHeader title={report.name || 'New report'} onRename={existing ? (name) => set({ name }) : undefined}>
        <Segmented aria-label="Mode" items={[{ id: 'total', label: 'Totals' }, { id: 'time', label: 'Over time' }]} value={report.mode === 'time' ? 'time' : 'total'} onChange={(mode) => set({ mode })} />
        <div className={styles.sentence}>
          Show
          <Select aria-label="Balance type" items={reportOptions.balanceType.map((b) => ({ id: b, label: balanceLabels[b] }))} value={report.balanceType} onChange={(balanceType) => set({ balanceType })} />
          by
          <Select aria-label="Split by" items={reportOptions.groupBy.map((g) => ({ id: g, label: splitLabels[g] }))} value={report.groupBy} onChange={(groupBy) => set({ groupBy })} />
          {overTime && (
            <>
              each
              <Select aria-label="Interval" items={[{ id: 'Daily', label: 'day' }, { id: 'Weekly', label: 'week' }, { id: 'Monthly', label: 'month' }, { id: 'Quarterly', label: 'quarter' }, { id: 'Yearly', label: 'year' }]} value={report.interval} onChange={(interval) => set({ interval })} />
            </>
          )}
          over
          <Select
            aria-label="Date range"
            items={[...reportOptions.dateRange.map((d) => ({ id: d as string, label: d.toLowerCase() })), { id: 'static', label: 'fixed dates' }]}
            value={report.isDateStatic ? 'static' : report.dateRange}
            onChange={(d) => (d === 'static' ? set({ isDateStatic: true, startDate: data?.start ?? report.startDate, endDate: data?.end ?? report.endDate }) : set({ isDateStatic: false, dateRange: d }))}
          />
          {report.isDateStatic && (
            <>
              <DateInput aria-label="From" value={report.startDate} onChange={(d) => d && set({ startDate: d })} />
              to
              <DateInput aria-label="To" value={report.endDate} onChange={(d) => d && set({ endDate: d })} />
            </>
          )}
          as
          <Select aria-label="Chart type" items={[...reportOptions.graphs[report.mode === 'time' ? 'time' : 'total']]} value={report.graphType} onChange={(graphType) => set({ graphType })} />
        </div>
        <span className={styles.break} />
        <>
          {report.groupBy !== 'Interval' && <Select aria-label="Sort" items={[...reportOptions.sortBy]} value={report.sortBy ?? 'desc'} onChange={(sortBy) => set({ sortBy })} />}
          <PopoverTrigger>
            <Button><Icon name="settings" size={16} />Options</Button>
            <Popover aria-label="Report options">
              <div className={styles.optionList}>
                {options.map(([key, label]) => <Switch key={key} isSelected={report[key]} onChange={(v) => set({ [key]: v })}>{label}</Switch>)}
              </div>
            </Popover>
          </PopoverTrigger>
          <Filters conditions={report.conditions} conditionsOp={report.conditionsOp} onChange={set} />
          <span className={styles.spacer} />
          {existing && <Button onPress={remove}><Icon name="trash" size={16} />Delete</Button>}
          {report.name ? <Button variant="accent" isDisabled={!dirty} onPress={() => void save()}>{existing ? (dirty ? 'Save changes' : 'Saved') : 'Save report'}</Button> : <Rename accent label="Save report" name="" onRename={(name) => void save(name)} />}
        </>
      </ReportHeader>
      <Pane main className={styles.chartPane} data-table={report.graphType === 'TableGraph' || undefined}>
        {!data ? <Skeleton /> : (
          <>
            <div className={styles.row}>
              <div>
                <h2 className={styles.h2}>{balanceLabels[report.balanceType].replace(/^./, (c) => c.toUpperCase())} by {splitLabels[report.groupBy] ?? report.groupBy}</h2>
                <p className={styles.sub}>{date(data.start)} to {date(data.end)} · <span data-money="">{money(data.total * (report.graphType === 'TableGraph' ? 1 : data.flip))}</span> in total</p>
              </div>
              <Link to={drill([...data.common, ...dateBetween(data.start, data.end)])} hidden={report.balanceType === 'Budgeted'}><Button size="sm">See the transactions</Button></Link>
            </div>
            <div className={report.graphType === 'TableGraph' || (report.graphType === 'BarGraph' && report.groupBy !== 'Interval') ? undefined : styles.chartLg}>
              <ReportView report={report} data={data} />
            </div>
          </>
        )}
      </Pane>
    </>
  )
}
