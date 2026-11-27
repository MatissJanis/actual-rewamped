import { Suspense, lazy, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { mutate, useFeatureFlag } from '../../data'
import type { FeatureFlag } from '../../data'
import { send } from '../../engine'
import { Button, EmptyState, Icon, Kicker, Link, Menu, MenuItem, MenuSeparator, MenuTrigger, PageHeader, Pane, Select, Skeleton, confirm, cx, toast, useGo } from '../../ui'
import { CalendarCard } from './Calendar'
import { CashFlowCard } from './CashFlow'
import { CustomCard } from './Custom'
import { Markdown } from './Markdown'
import { NetWorthCard } from './NetWorth'
import { SpendingCard } from './Spending'
import { SummaryCard } from './Summary'
import { starterFormula, usePages, useSavedReports, useWidgets } from './data'
import type { NewWidget, Widget, WidgetPatch } from './data'
import { useCommands } from '../command'
import { Rename } from './parts'
import styles from './parts.module.css'

// Rarely on a dashboard and heavy (the formula engine alone is most of a megabyte), so they load when a card needs them.
const FormulaCard = lazy(() => import('./Formula').then((m) => ({ default: m.FormulaCard })))
const more = () => import('./MoreReports')
const BudgetAnalysisCard = lazy(() => more().then((m) => ({ default: m.BudgetAnalysisCard })))
const ForecastCard = lazy(() => more().then((m) => ({ default: m.ForecastCard })))
const SankeyCard = lazy(() => more().then((m) => ({ default: m.SankeyCard })))
const CrossoverCard = lazy(() => more().then((m) => ({ default: m.CrossoverCard })))
const AgeOfMoneyCard = lazy(() => more().then((m) => ({ default: m.AgeOfMoneyCard })))

// ---------------------------------------------------------------- layout

const COLS = 12
type Box = { id: string; x: number; y: number; width: number; height: number }

/**
 * Settle a layout the way Actual's grid does: cards keep their column, never overlap, and float up.
 * `first` wins ties, so a card being dragged takes the spot it is dropped on and pushes the rest down.
 */
function settle(boxes: Box[], first?: string): Box[] {
  const placed: Box[] = []
  for (const raw of boxes.toSorted((a, b) => a.y - b.y || Number(b.id === first) - Number(a.id === first) || a.x - b.x)) {
    const width = Math.max(1, Math.min(COLS, raw.width))
    const b = { ...raw, width, x: Math.max(0, Math.min(COLS - width, raw.x)), height: Math.max(1, raw.height) }
    const hits = (y: number) => placed.some((p) => p.x < b.x + b.width && b.x < p.x + p.width && p.y < y + b.height && y < p.y + p.height)
    let y = Math.max(0, b.y)
    while (hits(y)) y++
    while (y > 0 && !hits(y - 1)) y--
    placed.push({ ...b, y })
  }
  return placed
}
if (import.meta.env.DEV) {
  const out = settle([{ id: 'a', x: 0, y: 0, width: 6, height: 2 }, { id: 'b', x: 0, y: 0, width: 6, height: 2 }, { id: 'c', x: 6, y: 9, width: 6, height: 1 }], 'b')
  console.assert(out.map((b) => `${b.id}${b.y}`).join() === 'b0,a2,c0', 'dashboard settle', out)
}

// ---------------------------------------------------------------- widgets

const kinds = {
  'net-worth-card': { name: 'Net worth', path: 'net-worth' },
  'cash-flow-card': { name: 'Cash flow', path: 'cash-flow' },
  'spending-card': { name: 'Spending', path: 'spending' },
  'summary-card': { name: 'Summary', path: 'summary' },
  'calendar-card': { name: 'Calendar', path: 'calendar' },
  'markdown-card': { name: 'Note', path: null },
  'custom-report': { name: 'Custom report', path: 'custom' },
  'crossover-card': { name: 'Crossover point', path: 'crossover' },
  'age-of-money-card': { name: 'Age of money', path: 'age-of-money' },
  // experimental in Actual: offered and drawn only while their flag is on (Settings, Experimental)
  'formula-card': { name: 'Formula', path: 'formula', flag: 'formulaMode' },
  'budget-analysis-card': { name: 'Budget analysis', path: 'budget-analysis', flag: 'budgetAnalysisReport' },
  'balance-forecast-card': { name: 'Balance forecast', path: 'forecast', flag: 'balanceForecastReport' },
  'sankey-card': { name: 'Money flow (Sankey)', path: 'sankey', flag: 'sankeyReport' },
  // not built here: kept on the dashboard (and in an export) with a note
  'monte-carlo-card': { name: 'Monte Carlo', path: null, flag: 'monteCarloReport', missing: true },
} satisfies Record<Widget['type'], { name: string; path: string | null; flag?: FeatureFlag; missing?: boolean }> as Record<Widget['type'], { name: string; path: string | null; flag?: FeatureFlag; missing?: boolean }>

const addable = [
  { type: 'net-worth-card', meta: null },
  { type: 'cash-flow-card', meta: null },
  { type: 'spending-card', meta: null },
  { type: 'summary-card', meta: { content: JSON.stringify({ type: 'sum' }) } },
  { type: 'calendar-card', meta: null },
  { type: 'crossover-card', meta: null },
  { type: 'age-of-money-card', meta: null },
  { type: 'formula-card', meta: starterFormula },
  { type: 'budget-analysis-card', meta: null },
  { type: 'balance-forecast-card', meta: null },
  { type: 'sankey-card', meta: null },
  { type: 'markdown-card', meta: { content: 'A note to yourself. Open the menu and choose **Edit text**.' } },
] as const

type CardProps = {
  widget: Widget
  box: Box
  hero: boolean
  dragging: boolean
  reportName?: string
  /** False while the widget's experimental flag is off. */
  enabled: boolean
  onDrag: (e: ReactPointerEvent, kind: 'move' | 'resize') => void
  onNudge: (e: KeyboardEvent, kind: 'move' | 'resize') => void
  /** True right after a drag, so the click that ends it does not open the report. */
  wasDragged: () => boolean
}

function WidgetCard({ widget, box, hero, dragging, reportName, enabled, onDrag, onNudge, wasDragged }: CardProps) {
  const [editing, setEditing] = useState<'name' | 'text' | null>(null)
  const kind = kinds[widget.type]
  const meta = widget.meta as { name?: string; content?: string; id?: string } | null
  const name = widget.type === 'custom-report' ? (reportName ?? kind.name) : meta?.name || kind.name
  const href = enabled && kind.path && (widget.type === 'custom-report' ? `/reports/custom/${meta?.id}` : `/reports/${kind.path}/${widget.id}`)
  const note = widget.type === 'markdown-card'
  const tall = box.height >= 3
  const saveMeta = (patch: object) => mutate('dashboard-update-widget', { id: widget.id, meta: { ...meta, ...patch } } as WidgetPatch)

  let body: ReactNode
  if (!enabled) body = <p className={styles.quiet}>{kind.missing ? `${kind.name} is not available in this app yet. The card is kept on your dashboard and works in Actual.` : `${kind.name} is an experimental report. Turn it on under Settings, Experimental to see this card.`}</p>
  else if (widget.type === 'net-worth-card') body = <NetWorthCard widget={widget} tall={tall} hero={hero} />
  else if (widget.type === 'cash-flow-card') body = <CashFlowCard widget={widget} tall={tall} />
  else if (widget.type === 'spending-card') body = <SpendingCard widget={widget} tall={tall} />
  else if (widget.type === 'summary-card') body = <SummaryCard widget={widget} />
  else if (widget.type === 'calendar-card') body = <CalendarCard widget={widget} />
  else if (widget.type === 'custom-report') body = <CustomCard widget={widget} />
  else if (widget.type === 'formula-card') body = <FormulaCard widget={widget} />
  else if (widget.type === 'budget-analysis-card') body = <BudgetAnalysisCard widget={widget} tall={tall} />
  else if (widget.type === 'balance-forecast-card') body = <ForecastCard widget={widget} tall={tall} />
  else if (widget.type === 'sankey-card') body = <SankeyCard widget={widget} />
  else if (widget.type === 'crossover-card') body = <CrossoverCard widget={widget} tall={tall} />
  else if (widget.type === 'age-of-money-card') body = <AgeOfMoneyCard widget={widget} tall={tall} />
  else if (widget.type === 'markdown-card')
    body = editing === 'text' ? (
      <form
        className={styles.noteEdit}
        onSubmit={(e) => {
          e.preventDefault()
          void saveMeta({ content: new FormData(e.currentTarget).get('content') })
          setEditing(null)
        }}
      >
        <textarea name="content" aria-label="Note text (Markdown)" defaultValue={widget.meta.content} autoFocus onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} />
        <span><Button size="sm" onPress={() => setEditing(null)}>Cancel</Button><Button size="sm" variant="accent" type="submit">Save</Button></span>
      </form>
    ) : <div className={styles.note} style={{ textAlign: widget.meta.text_align }}><Markdown text={widget.meta.content ?? ''} /></div>
  else body = <p className={styles.quiet}>This kind of report is not available in this app yet. It is kept on your dashboard and will work in Actual.</p>

  return (
    <article
      className={cx(styles.card, hero && styles.drench)}
      data-kind={widget.type}
      data-dragging={dragging || undefined}
      style={{ gridColumn: `${box.x + 1} / span ${box.width}`, gridRow: `${box.y + 1} / span ${box.height}`, order: box.y * COLS + box.x /* reading order, for the phone's stacked layout */, viewTransitionName: hero ? 'hero' : undefined }}
    >
      <header onPointerDown={(e) => onDrag(e, 'move')}>
        {editing === 'name' ? (
          <input
            className={styles.nameInput}
            aria-label="Card name"
            defaultValue={name}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => {
              const next = e.currentTarget.value.trim()
              setEditing(null)
              if (!next || next === name) return
              if (widget.type === 'custom-report') void send('report/get').then((all) => {
                const report = all.find((r) => r.id === widget.meta.id)
                return report && mutate('report/update', { ...report, name: next })
              })
              else void saveMeta({ name: next })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              else if (e.key === 'Escape') setEditing(null)
            }}
          />
        ) : href ? (
          <Link to={href} draggable={false} className={styles.cardTitle} onClick={(e) => wasDragged() && e.preventDefault()}><span>{name}</span><Icon name="right" size={14} /></Link>
        ) : (
          <span className={styles.cardTitle}>{note ? '' : name}</span>
        )}
        <span className={styles.cardTools}>
          <button type="button" className={styles.grip} aria-label={`Move ${name}. Arrow keys move it one step.`} onKeyDown={(e) => onNudge(e, 'move')}><Icon name="more" size={16} /></button>
          <MenuTrigger>
            <Button variant={hero ? 'onColor' : 'quiet'} size="sm" iconOnly aria-label={`${name} options`}><Icon name="down" size={14} /></Button>
            <Menu placement="bottom end">
              {href && <MenuItem icon="reports" href={href}>Open</MenuItem>}
              {note ? <MenuItem icon="edit" onAction={() => setEditing('text')}>Edit text</MenuItem> : href && <MenuItem icon="edit" onAction={() => setTimeout(() => setEditing('name'), 200) /* after the menu has handed focus back */}>Rename</MenuItem>}
              {note && (['left', 'center', 'right'] as const).map((a) => <MenuItem key={a} onAction={() => void saveMeta({ text_align: a })}>Align {a}</MenuItem>)}
              <MenuSeparator />
              <MenuItem icon="trash" danger onAction={() => void mutate('dashboard-remove-widget', widget.id)}>Remove</MenuItem>
            </Menu>
          </MenuTrigger>
        </span>
      </header>
      <div className={styles.cardBody}><Suspense fallback={<Skeleton />}>{body}</Suspense></div>
      <button type="button" className={styles.resize} aria-label={`Resize ${name}. Arrow keys change its size.`} onPointerDown={(e) => onDrag(e, 'resize')} onKeyDown={(e) => onNudge(e, 'resize')} />
    </article>
  )
}

// ---------------------------------------------------------------- screen

/** The reports dashboard: the user's own grid of cards, stored in the budget and shared with Actual. */
export function Dashboard() {
  const [params] = useSearchParams()
  const go = useGo()
  const { data: pages } = usePages()
  const page = pages?.find((p) => p.id === params.get('page')) ?? pages?.[0]
  const { data: widgets } = useWidgets(page?.id)
  const { data: saved } = useSavedReports()
  const grid = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const dragged = useRef(false)
  const flags: Record<string, boolean> = {
    formulaMode: useFeatureFlag('formulaMode'),
    budgetAnalysisReport: useFeatureFlag('budgetAnalysisReport'),
    balanceForecastReport: useFeatureFlag('balanceForecastReport'),
    sankeyReport: useFeatureFlag('sankeyReport'),
    monteCarloReport: useFeatureFlag('monteCarloReport'),
  }
  const enabled = (type: Widget['type']) => !kinds[type].flag || flags[kinds[type].flag]
  const [preview, setPreview] = useState<Box[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  const boxes = settle(preview ?? widgets ?? [])
  const at = new Map(boxes.map((b) => [b.id, b]))
  const inOrder = (widgets ?? []).toSorted((a, b) => at.get(a.id)!.y - at.get(b.id)!.y || at.get(a.id)!.x - at.get(b.id)!.x)
  const heroId = inOrder.find((w) => w.type === 'net-worth-card')?.id

  async function commit(layout: Box[]) {
    const changed = layout.filter((b) => {
      const w = widgets!.find((x) => x.id === b.id)!
      return w.x !== b.x || w.y !== b.y || w.width !== b.width || w.height !== b.height
    })
    try {
      if (changed.length) await mutate('dashboard-update', changed.map(({ id, x, y, width, height }) => ({ id, x, y, width, height })))
    } finally {
      setPreview(null)
    }
  }
  const change = (box: Box, kind: 'move' | 'resize', dx: number, dy: number): Box =>
    kind === 'move' ? { ...box, x: Math.max(0, Math.min(COLS - box.width, box.x + dx)), y: Math.max(0, box.y + dy) } : { ...box, width: Math.max(2, Math.min(COLS - box.x, box.width + dx)), height: Math.max(1, box.height + dy) }

  function onDrag(e: ReactPointerEvent, box: Box, kind: 'move' | 'resize') {
    if (e.button !== 0 || !grid.current) return
    if (matchMedia('(max-width: 700px)').matches) return // phones stack the cards in reading order; arranging them is a wide-screen job
    if (kind === 'move' && (e.target as HTMLElement).closest('button, input, textarea')) return
    const style = getComputedStyle(grid.current)
    const gap = parseFloat(style.columnGap)
    const colW = (grid.current.clientWidth + gap) / COLS
    const rowH = parseFloat(style.gridAutoRows) + gap
    const [x0, y0] = [e.clientX, e.clientY]
    const base = boxes
    let latest: Box[] | null = null
    const move = (ev: PointerEvent) => {
      if (!latest && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6) return
      latest = settle(base.map((b) => (b.id === box.id ? change(box, kind, Math.round((ev.clientX - x0) / colW), Math.round((ev.clientY - y0) / rowH)) : b)), box.id)
      setDragId(box.id)
      setPreview(latest)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      setDragId(null)
      if (!latest) return
      dragged.current = true
      setTimeout(() => (dragged.current = false))
      void commit(latest)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
    if (kind === 'resize') e.preventDefault()
  }
  function onNudge(e: KeyboardEvent, box: Box, kind: 'move' | 'resize') {
    const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (!step) return
    e.preventDefault()
    const next = settle(boxes.map((b) => (b.id === box.id ? change(box, kind, step[0], step[1]) : b)), box.id)
    setPreview(next)
    void commit(next)
  }

  const add = (type: Widget['type'], meta: unknown) =>
    mutate('dashboard-add-widget', { type, width: 4, height: 2, meta, dashboard_page_id: page!.id } as NewWidget)

  useCommands(page ? [{
    id: 'reports.add-card', title: 'Add a card to this dashboard', icon: 'plus', keywords: 'widget new report',
    page: { title: 'Add a card', placeholder: 'Which kind?', items: () => addable.filter((a) => enabled(a.type)).map((a) => ({ id: `reports.add:${a.type}`, title: kinds[a.type].name, icon: 'reports', run: () => add(a.type, a.meta) })) },
  }] : [])

  function exportJson() {
    const out = {
      version: 1,
      widgets: (widgets ?? []).map(({ id: _id, tombstone: _t, dashboard_page_id: _p, ...w }) => (w.type === 'custom-report' ? { ...w, meta: saved?.find((r) => r.id === w.meta.id) } : w)).filter((w) => w.meta !== undefined),
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }))
    a.download = `${page?.name ?? 'dashboard'}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  async function importJson(f: File) {
    if (!(await confirm({ title: 'Replace this dashboard?', body: `Every card on ${page!.name} is replaced with the ones in ${f.name}.`, confirmLabel: 'Import' }))) return
    await send('upload-file-web', { filename: f.name, contents: await f.arrayBuffer() })
    await mutate('dashboard-import', { filePath: `/uploads/${f.name}`, dashboardPageId: page!.id })
    toast('Dashboard imported')
  }

  return (
    <>
      <PageHeader
        toolbar={
          <>
            {pages && pages.length > 1 ? <Select aria-label="Dashboard" items={pages.map((p) => ({ id: p.id, label: p.name }))} value={page?.id ?? null} onChange={(id) => go(`/reports?page=${id}`)} /> : <Kicker>{page?.name ?? 'Dashboard'}</Kicker>}
            {page && <Rename name={page.name} onRename={(name) => void mutate('dashboard-rename', { id: page.id, name })} />}
            {page && (
              <>
                <span className={styles.spacer} />
            <MenuTrigger>
                  <Button variant="accent"><Icon name="plus" size={16} />Add a card</Button>
                  <Menu>
                    {addable.filter((a) => enabled(a.type)).map((a) => <MenuItem key={a.type} onAction={() => void add(a.type, a.meta)}>{kinds[a.type].name}</MenuItem>)}
                    <MenuSeparator />
                    <MenuItem icon="sparkle" href={`/reports/custom/new?page=${page.id}`}>New custom report</MenuItem>
                    {saved?.map((r) => <MenuItem key={r.id} onAction={() => void add('custom-report', { id: r.id })}>{r.name}</MenuItem>)}
                  </Menu>
                </MenuTrigger>
                <MenuTrigger>
                  <Button iconOnly aria-label="Dashboard options"><Icon name="settings" /></Button>
                  <Menu>
                    <MenuItem icon="plus" onAction={() => void mutate('dashboard-create', { name: `Dashboard ${pages!.length + 1}` }).then((id) => go(`/reports?page=${id}`))}>New dashboard</MenuItem>
                    <MenuItem icon="exit" onAction={exportJson}>Export as JSON</MenuItem>
                    <MenuItem icon="files" onAction={() => file.current?.click()}>Import from JSON</MenuItem>
                    <MenuSeparator />
                    <MenuItem
                      icon="undo"
                      onAction={async () => {
                        if (await confirm({ title: 'Reset this dashboard?', body: 'Its cards are replaced with the default set. Saved custom reports are kept.', confirmLabel: 'Reset', danger: true })) await mutate('dashboard-reset', page.id)
                      }}
                    >
                      Reset to default
                    </MenuItem>
                    {pages!.length > 1 && (
                      <MenuItem
                        icon="trash"
                        danger
                        onAction={async () => {
                          if (!(await confirm({ title: `Delete ${page.name}?`, body: 'The dashboard and its cards are removed.', confirmLabel: 'Delete dashboard', danger: true }))) return
                          await mutate('dashboard-delete', page.id)
                          go('/reports')
                        }}
                      >
                        Delete dashboard
                      </MenuItem>
                    )}
                  </Menu>
                </MenuTrigger>
                <input
                  ref={file}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(e) => {
                    const f = e.currentTarget.files?.[0]
                    e.currentTarget.value = ''
                    if (f) void importJson(f)
                  }}
                />
              </>
            )}
          </>
        }
        title="Reports"
      />
      {!widgets ? (
        <Pane main padded><Skeleton /></Pane>
      ) : !widgets.length ? (
        <Pane main>
          <EmptyState icon="reports" title="An empty dashboard" action={<Button variant="accent" onPress={() => void mutate('dashboard-reset', page!.id)}>Start with the default cards</Button>}>
            Add cards one at a time from the button above, or start from the default set and rearrange it.
          </EmptyState>
        </Pane>
      ) : (
        <div ref={grid} className={styles.grid} data-dragging={dragId != null || undefined}>
          {widgets.map((w) => (
            <WidgetCard
              key={w.id}
              widget={w}
              box={at.get(w.id)!}
              hero={w.id === heroId}
              enabled={enabled(w.type) && !kinds[w.type].missing}
              dragging={w.id === dragId}
              reportName={w.type === 'custom-report' ? saved?.find((r) => r.id === w.meta.id)?.name : undefined}
              onDrag={(e, kind) => onDrag(e, at.get(w.id)!, kind)}
              onNudge={(e, kind) => onNudge(e, at.get(w.id)!, kind)}
              wasDragged={() => dragged.current}
            />
          ))}
        </div>
      )}
    </>
  )
}
