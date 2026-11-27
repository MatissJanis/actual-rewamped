import { useCallback, useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { mutate, useBudgetMonths, useCategories, useFeatureFlag, usePrefs } from '../../data'
import { money, monthName, months } from '../../format'
import { Button, EmptyState, Icon, Kicker, Menu, MenuItem, MenuSeparator, MenuTrigger, PageHeader, Pane, Select, reducedMotion, toast, useGo } from '../../ui'
import { useCommands } from '../command'
import { BudgetTable } from './BudgetTable'
import { num, prefetchSheets, run, templateToast, useNotes, useSheets, useStored } from './data'
import type { View } from './data'
import { NoteButton } from './panels'
import { ToBudgetCard, TrackingCard } from './ToBudgetCard'

/**
 * How many months fit in the element this ref is put on: `auto` leaves the names room to breathe, `max` is the most that can be squeezed in.
 * The numbers mirror BudgetTable.module.css: paddings 56, focused month block 316 + gap, each compact month 236 + gap.
 */
function useFit() {
  // The table fills <main>, which is on the page before this screen mounts: starting from its width means the first render
  // already has the right number of months, instead of drawing one month and then the whole table again.
  const [width, setWidth] = useState(() => Math.floor(document.querySelector('main')?.getBoundingClientRect().width ?? 0))
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const count = (names: number) => Math.max(1, 1 + Math.floor((width - 56 - names - 332) / 252))
  return { auto: count(230), max: count(180), ref }
}

/**
 * The budget for one month, with the following months beside it when there is room.
 * The month lives in the URL: `/budget` is this month, `/budget/2026-10` any other.
 */
export function BudgetScreen() {
  const params = useParams()
  const current = months.currentMonth()
  const month = params.month && months.isValidYearMonth(params.month) ? params.month : current
  const { data: prefs } = usePrefs()
  const { data: known } = useBudgetMonths()
  const { data: categories } = useCategories()
  const { data: notes } = useNotes()
  const [showHidden, setShowHidden] = useStored('budget.showHiddenCategories', false)
  const [collapsed, setCollapsed] = useStored<string[]>('budget.collapsed', [])
  const [wanted, setWanted] = useStored('budget.monthCount', 0) // 0: as many as fit comfortably
  const fit = useFit()
  const count = wanted ? Math.min(wanted, fit.max) : fit.auto
  const go = useGo()

  const templates = useFeatureFlag('goalTemplatesEnabled')
  const tracking = prefs?.budgetType === 'tracking'
  const has = (m: string) => !known || known.includes(m)
  const shown = months.rangeInclusive(month, months.addMonths(month, count - 1)).filter((m, i) => i === 0 || has(m))
  const sheets = useSheets(shown, tracking, !!prefs && has(month)).map((r) => r.data)
  const sheet = sheets[0]
  const view: View = {
    months: shown,
    sheets,
    tracking,
    showHidden,
    groups: categories?.grouped ?? [],
    notes: notes ?? new Map(),
    currency: prefs?.defaultCurrencyCode ?? '',
    templates,
    automations: useFeatureFlag('goalTemplatesUIEnabled'),
  }

  // `?focus=<categoryId>` (the command bar's "jump to category"): reveal the row, focus its budgeted cell, flash it, drop the param.
  const [search, setSearch] = useSearchParams()
  const focus = search.get('focus')
  const ready = !!categories && !!sheet
  useEffect(() => {
    if (!focus || !ready) return
    const done = () => setSearch((p) => (p.delete('focus'), p), { replace: true })
    const group = categories.grouped.find((g) => g.categories?.some((c) => c.id === focus))
    if (!group) return done()
    if (collapsed.includes(group.id)) return setCollapsed(collapsed.filter((id) => id !== group.id)) // runs again once expanded
    if (!showHidden && (group.hidden || group.categories?.find((c) => c.id === focus)?.hidden)) return setShowHidden(true)
    const row = document.querySelector<HTMLElement>(`[data-category="${CSS.escape(focus)}"]`)
    if (!row) return
    row.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' })
    row.querySelector<HTMLElement>('[data-amount] button, a')?.focus({ preventScroll: true })
    row.dataset.flash = '' // BudgetTable.module.css plays the highlight
    setTimeout(() => delete row.dataset.flash, 1700)
    done()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the setters are stable enough; re-running on data refreshes would refocus
  }, [focus, ready, collapsed, showHidden])

  // Runs again whenever the focused month's numbers are refreshed, so the neighbours are never older than what is on screen.
  const after = months.addMonths(month, count)
  useEffect(() => {
    if (sheet) prefetchSheets([months.prevMonth(month), after].filter((m) => !known || known.includes(m)), tracking)
  }, [sheet, month, after, known, tracking])

  const goMonth = (to: string) => go(to === current ? '/budget' : `/budget/${to}`, to > month ? 'next' : 'prev')
  const prev = months.prevMonth(month)
  const next = months.nextMonth(month)
  const all = (name: 'budget/copy-previous-month' | 'budget/set-zero' | 'budget/set-3month-avg' | 'budget/set-6month-avg' | 'budget/set-12month-avg') => run(mutate(name, { month }))
  useCommands([
    { id: 'budget.copy-last-month', title: "Copy last month's budget", icon: 'copy', keywords: 'previous repeat', run: () => all('budget/copy-previous-month') },
    { id: 'budget.toggle-hidden', title: showHidden ? 'Leave out hidden categories' : 'Show hidden categories', icon: showHidden ? 'eyeOff' : 'eye', run: () => setShowHidden(!showHidden) },
  ])
  const undoHint = `Undo with ${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘Z' : 'Ctrl+Z'}`
  const here = monthName(month)

  return (
    <>
      <PageHeader
        mega
        titleTransition="month"
        title={here}
        toolbar={
          <>
            <Button iconOnly aria-label="Previous month" isDisabled={!has(prev)} onPress={() => goMonth(prev)}><Icon name="left" /></Button>
            <Button iconOnly aria-label="Next month" isDisabled={!has(next)} onPress={() => goMonth(next)}><Icon name="right" /></Button>
            <Kicker>{months.getYear(month)}</Kicker>
            {month !== current && <Button onPress={() => goMonth(current)}>This month</Button>}
            {fit.max > 1 && (
              <Select
                aria-label="Months shown side by side"
                value={wanted > fit.max ? fit.max : wanted}
                onChange={setWanted}
                items={[{ id: 0, label: `Auto (${fit.auto})` }, ...Array.from({ length: fit.max }, (_, i) => ({ id: i + 1, label: i ? `${i + 1} months` : '1 month' }))]}
              />
            )}
            <NoteButton id={`budget-${month}`} name={`${here} ${months.getYear(month)}`} note={notes?.get(`budget-${month}`)} />
            <MenuTrigger>
              <Button iconOnly aria-label={`Actions for ${here}`}><Icon name="more" /></Button>
              <Menu>
                <MenuItem onAction={() => all('budget/copy-previous-month')}>Copy last month's budget</MenuItem>
                <MenuItem onAction={() => all('budget/set-3month-avg')}>Set budgets to 3 month average</MenuItem>
                <MenuItem onAction={() => all('budget/set-6month-avg')}>Set budgets to 6 month average</MenuItem>
                <MenuItem onAction={() => all('budget/set-12month-avg')}>Set budgets to yearly average</MenuItem>
                <MenuItem onAction={() => run(mutate('budget/set-zero', { month }).then(() => toast(`${here} budgets set to zero. ${undoHint}`)))}>Set budgets to zero</MenuItem>
                {view.templates && (
                  <>
                    <MenuSeparator />
                    <MenuItem icon="check" onAction={() => run(mutate('budget/check-templates').then(templateToast))}>Check templates</MenuItem>
                    <MenuItem icon="sparkle" onAction={() => run(mutate('budget/apply-goal-template', { month }).then(templateToast))}>Apply budget templates</MenuItem>
                    <MenuItem icon="sparkle" onAction={() => run(mutate('budget/overwrite-goal-template', { month }).then(templateToast))}>Overwrite with templates</MenuItem>
                    {!tracking && <MenuItem icon="transfer" onAction={() => run(mutate('budget/cleanup-goal-template', { month }).then(templateToast))}>End of month cleanup</MenuItem>}
                  </>
                )}
                <MenuSeparator />
                <MenuItem icon="eye" onAction={() => setShowHidden(!showHidden)}>{showHidden ? 'Leave out hidden categories' : 'Show hidden categories'}</MenuItem>
                <MenuItem icon="up" onAction={() => setCollapsed(view.groups.map((g) => g.id))}>Collapse all groups</MenuItem>
                <MenuItem icon="down" onAction={() => setCollapsed([])}>Expand all groups</MenuItem>
              </Menu>
            </MenuTrigger>
          </>
        }
        hero={sheet && (tracking ? <TrackingCard sheet={sheet} /> : <ToBudgetCard view={view} sheet={sheet} />)}
      >
        {sheet &&
          (tracking ? (
            <>
              Income <b data-money="">{money(num(sheet, 'total-income'))}</b> of <span data-money="">{money(num(sheet, 'total-budget-income'))}</span> &nbsp;·&nbsp; Spent <b data-money="">{money(-num(sheet, 'total-spent'))}</b> of <span data-money="">{money(num(sheet, 'total-budgeted'))}</span>
            </>
          ) : (
            <>
              Income <b data-money="">{money(num(sheet, 'total-income'))}</b> &nbsp;·&nbsp; Budgeted <b data-money="">{money(-num(sheet, 'total-budgeted'))}</b> &nbsp;·&nbsp; Spent <b data-money="">{money(-num(sheet, 'total-spent'))}</b>
            </>
          ))}
      </PageHeader>
      <div ref={fit.ref}>
        {has(month) ? (
          <BudgetTable view={view} collapsed={collapsed} setCollapsed={setCollapsed} goMonth={goMonth} focusId={focus} />
        ) : (
          <Pane main>
            <EmptyState icon="calendar" title={`No budget for ${here} ${months.getYear(month)}`} action={<Button variant="accent" onPress={() => goMonth(current)}>Go to this month</Button>}>
              This month is outside the range your budget covers.
            </EmptyState>
          </Pane>
        )}
      </div>
    </>
  )
}
