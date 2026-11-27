import type { RuleConditionEntity, TransactionFilterEntity } from '@actual-app/core/types/models'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useLocation } from 'react-router'
import { sections } from '../../app/sections'
import { closeBudget, exportBudget, mutate, redo, syncNow, undo, useAccounts, useBudgetFile, useBudgetMonths, useCategories, usePayees, usePrivacy } from '../../data'
import { send } from '../../engine'
import { dateShort, money, monthYear, months } from '../../format'
import { cardAccent, confetti, groupColor, setTheme, toast, useGo } from '../../ui'
import { usePages, useSavedReports } from '../reports/data'
import { useNames, useRules, useSavedFilters, useSchedules } from '../rules/data'
import { describeAction, describeCondition, partText } from '../rules/meta'
import { openShortcuts } from './registry'
import type { Command, Page } from './registry'

const filtered = (conditions: unknown[], op?: string) => `/accounts?filters=${encodeURIComponent(JSON.stringify(conditions))}${op === 'or' ? '&op=or' : ''}`
const sectionKeys: Record<string, string> = { budget: 'b', accounts: 'a', reports: 'r', schedules: 's', payees: 'p', rules: 'u', tags: 't', settings: ',' }
const accent = (id: string) => `var(--accent-${id})`

/** Where the user is, as far as commands care. */
function usePlace() {
  const { pathname, search } = useLocation()
  const [, area, sub] = pathname.split('/')
  return {
    pathname,
    search,
    onBudget: area === 'budget' || pathname === '/',
    month: area === 'budget' && sub && months.isValidYearMonth(sub) ? sub : months.currentMonth(),
    onAccounts: area === 'accounts',
    accountId: area === 'accounts' && sub && !['on-budget', 'off-budget', 'uncategorized'].includes(sub) ? sub : undefined,
  }
}

/** Navigation and actions: always loaded, because their shortcuts work without the bar. */
export function useGlobalCommands(): Command[] {
  const go = useGo()
  const place = usePlace()
  const { data: file } = useBudgetFile()
  const { data: accounts } = useAccounts()
  const { data: known } = useBudgetMonths()
  const [hidden, togglePrivacy] = usePrivacy()

  const open = accounts?.filter((a) => !a.closed) ?? []
  const here = open.find((a) => a.id === place.accountId)
  const current = months.currentMonth()
  const monthPath = (m: string) => (m === current ? '/budget' : `/budget/${m}`)
  const has = (m: string) => !known || known.includes(m)
  const goMonth = (m: string) => (has(m) ? go(monthPath(m), !place.onBudget ? 'nav' : m > place.month ? 'next' : 'prev') : toast(`There is no budget for ${monthYear(m)}`))
  // The accounts screen opens its new-transaction row for `?add=1`.
  const addIn = (path: string, search = '') => {
    const p = new URLSearchParams(search)
    p.set('add', '1')
    go(`${path}?${p}`)
  }

  const addPage: Page = {
    title: 'Add transaction',
    placeholder: 'Which account?',
    items: () => open.map((a) => ({ id: `add:${a.id}`, title: a.name, group: a.offbudget ? 'Off budget' : 'On budget', icon: 'plus', accent: cardAccent(a.color), hint: money(a.balance), money: true, run: () => addIn(`/accounts/${a.id}`) })),
  }
  const createAccount = (name: string, offBudget: boolean) => async () => {
    const id = await mutate('account-create', { name, balance: 0, offBudget })
    toast(`${name} is ready`)
    go(`/accounts/${id}`)
  }
  const accountPage: Page = {
    title: 'Add account',
    placeholder: 'Name the account, e.g. Holiday savings',
    free: true,
    items: (name) =>
      name
        ? [
            { id: 'new-account:on', title: `Create “${name}”`, group: 'New account', icon: 'plus', accent: accent('accounts'), hint: 'On budget', run: createAccount(name, false) },
            { id: 'new-account:off', title: `Create “${name}” off budget`, group: 'New account', icon: 'plus', accent: accent('accounts'), hint: 'Tracked, not budgeted', run: createAccount(name, true) },
          ]
        : [],
  }
  const monthPage: Page = {
    title: 'Go to month',
    placeholder: 'Month, e.g. March or 2026-03',
    items: () =>
      (known ?? [])
        .toSorted((a, b) => Math.abs(months.differenceInCalendarMonths(a, current)) - Math.abs(months.differenceInCalendarMonths(b, current)))
        .map((m) => ({ id: `month:${m}`, title: monthYear(m), group: 'Months', icon: 'calendar', accent: accent('budget'), keywords: m, hint: m === current ? 'This month' : undefined, run: () => goMonth(m) })),
  }

  const nav: Command[] = sections.map((s) => ({
    id: `nav:${s.id}`, title: s.label, group: 'Go to', icon: s.icon, accent: accent(s.id), shortcut: `g ${sectionKeys[s.id]}`, run: () => go(s.path),
    keywords: { budget: 'envelopes categories home', accounts: 'all accounts transactions register', reports: 'dashboard charts net worth cash flow', schedules: 'recurring bills upcoming', payees: 'merchants', rules: 'automation', tags: 'labels', settings: 'preferences options formats theme language' }[s.id],
  }))
  const more: Command[] = [
    { id: 'nav:on-budget', title: 'On budget accounts', group: 'Go to', icon: 'accounts', accent: accent('accounts'), run: () => go('/accounts/on-budget') },
    { id: 'nav:off-budget', title: 'Off budget accounts', group: 'Go to', icon: 'accounts', accent: accent('accounts'), run: () => go('/accounts/off-budget') },
    { id: 'nav:uncategorized', title: 'Uncategorized transactions', group: 'Go to', icon: 'filter', accent: accent('accounts'), keywords: 'missing category', run: () => go('/accounts/uncategorized') },
    { id: 'nav:settings-sync', title: 'Settings: sync and security', group: 'Go to', icon: 'cloud', accent: accent('settings'), keywords: 'server sign in password encryption key users', run: () => go('/settings#sync') },
    { id: 'nav:settings-data', title: 'Settings: data and advanced', group: 'Go to', icon: 'settings', accent: accent('settings'), keywords: 'export reset cache repair fix splits experimental', run: () => go('/settings#data') },
  ]

  const actions: Command[] = [
    here
      ? { id: 'add-transaction', title: `Add transaction in ${here.name}`, group: 'Actions', icon: 'plus', accent: cardAccent(here.color), shortcut: 't', when: () => true, keywords: 'new', run: () => addIn(place.pathname, place.search) }
      : place.onAccounts
        ? { id: 'add-transaction', title: 'Add transaction', group: 'Actions', icon: 'plus', accent: accent('accounts'), shortcut: 't', when: () => true, keywords: 'new', run: () => addIn(place.pathname, place.search) }
        : { id: 'add-transaction', title: 'Add transaction', group: 'Actions', icon: 'plus', accent: accent('accounts'), keywords: 'new', page: addPage },
    ...(place.onAccounts ? [{ id: 'add-transaction-in', title: 'Add transaction in another account', group: 'Actions', icon: 'plus', accent: accent('accounts'), keywords: 'new', page: addPage } satisfies Command] : []),
    { id: 'add-account', title: 'Add account', group: 'Actions', icon: 'plus', accent: accent('accounts'), keywords: 'new create bank', page: accountPage },
    { id: 'new-schedule', title: 'New schedule', group: 'Actions', icon: 'schedules', accent: accent('schedules'), keywords: 'add create recurring bill', run: () => go('/schedules?id=new') },
    { id: 'new-rule', title: 'New rule', group: 'Actions', icon: 'rules', accent: accent('rules'), keywords: 'add create automation', run: () => go('/rules?id=new') },
    { id: 'new-report', title: 'New custom report', group: 'Actions', icon: 'reports', accent: accent('reports'), keywords: 'add create chart', run: () => go('/reports/custom/new') },
    { id: 'month:this', title: 'Budget: this month', group: 'Actions', icon: 'calendar', accent: accent('budget'), shortcut: '0', when: () => place.onBudget && place.month !== current, keywords: 'today current', run: () => goMonth(current) },
    { id: 'month:prev', title: place.onBudget ? `Budget: previous month (${monthYear(months.prevMonth(place.month))})` : 'Budget: last month', group: 'Actions', icon: 'left', accent: accent('budget'), shortcut: 'ArrowLeft', when: () => place.onBudget, run: () => goMonth(months.prevMonth(place.month)) },
    { id: 'month:next', title: place.onBudget ? `Budget: next month (${monthYear(months.nextMonth(place.month))})` : 'Budget: next month', group: 'Actions', icon: 'right', accent: accent('budget'), shortcut: 'ArrowRight', when: () => place.onBudget, run: () => goMonth(months.nextMonth(place.month)) },
    { id: 'month:pick', title: 'Budget: go to month', group: 'Actions', icon: 'calendar', accent: accent('budget'), keywords: 'pick choose jump', page: monthPage },
    { id: 'sync', title: 'Sync now', group: 'Actions', icon: 'sync', keywords: 'refresh server upload download', run: () => (file?.cloudFileId ? syncNow().then(() => toast('Synced')) : toast('This budget lives only in this browser, so there is nothing to sync')) },
    { id: 'undo', title: 'Undo', group: 'Actions', icon: 'undo', shortcut: 'mod+z', passive: true, run: undo },
    { id: 'redo', title: 'Redo', group: 'Actions', icon: 'redo', shortcut: 'mod+shift+z', passive: true, run: redo },
    { id: 'privacy', title: hidden ? 'Show amounts' : 'Hide amounts', group: 'Actions', icon: hidden ? 'eye' : 'eyeOff', shortcut: 'mod+shift+p', passive: true, keywords: 'privacy mode blur toggle', run: togglePrivacy },
    { id: 'theme:light', title: 'Theme: light', group: 'Actions', icon: 'sparkle', keywords: 'appearance look', run: () => (setTheme('light'), toast('Light it is')) },
    { id: 'theme:dark', title: 'Theme: dark', group: 'Actions', icon: 'sparkle', keywords: 'appearance look night', run: () => (setTheme('dark'), toast('Lights down')) },
    { id: 'theme:midnight', title: 'Theme: midnight', group: 'Actions', icon: 'sparkle', keywords: 'appearance look dark black night contrast', run: () => (setTheme('midnight'), toast('Midnight it is')) },
    { id: 'theme:auto', title: 'Theme: follow the system', group: 'Actions', icon: 'sparkle', keywords: 'appearance look dark auto', run: () => (setTheme('auto'), toast('Following your device')) },
    { id: 'export', title: 'Export budget', group: 'Actions', icon: 'download', keywords: 'backup download zip', run: () => exportBudget(file?.budgetName ?? 'budget').then(() => toast('Export downloaded')) },
    { id: 'close', title: 'Switch budget', group: 'Actions', icon: 'exit', keywords: 'close file open another', run: closeBudget },
    { id: 'shortcuts', title: 'Keyboard shortcuts', group: 'Actions', icon: 'key', shortcut: '?', keywords: 'help keys hotkeys', run: openShortcuts },
    // a bit of fun: only found by asking for it
    { id: 'fun:party', title: 'Throw a little party', group: 'Just for fun', icon: 'sparkle', accent: accent('payees'), hidden: true, keywords: 'confetti celebrate party hooray yay payday', run: () => { const el = document.querySelector<HTMLElement>('header button'); if (el) confetti(el) } },
    { id: 'fun:coin', title: 'Should I buy it? Flip a coin', group: 'Just for fun', icon: 'contactless', accent: accent('schedules'), hidden: true, keywords: 'coin toss heads tails decide random', run: () => toast(Math.random() < 0.5 ? 'Heads. Treat yourself' : 'Tails. Your budget says thanks') },
  ]
  return [...nav, ...more, ...actions]
}

/** Everything in the budget you can jump to. Mounted only while the bar is open; reads the shared, already cached queries. */
export function useEntityCommands(): Command[] {
  const go = useGo()
  const place = usePlace()
  const { data: accounts } = useAccounts()
  const { data: categories } = useCategories()
  const { data: payees } = usePayees()
  const { data: reports } = useSavedReports()
  const { data: pages } = usePages()
  const { data: schedules } = useSchedules()
  const { data: filters } = useSavedFilters()
  const { data: rules } = useRules()
  const { data: tags } = useQuery({ queryKey: ['tags'], queryFn: () => send('tags-get') }) // the same query the tags and accounts screens read
  const names = useNames()
  const budgetPath = place.onBudget && place.pathname !== '/' ? place.pathname : '/budget'

  return useMemo(() => {
    const cond = (field: string, value: string) => [{ field, op: 'is', value }]
    return [
      ...(accounts ?? []).map((a): Command => ({
        id: `account:${a.id}`, title: a.name, group: 'Accounts', icon: 'accounts', accent: a.closed ? undefined : cardAccent(a.color), hint: money(a.balance), money: true,
        keywords: a.closed ? 'closed' : a.offbudget ? 'off budget' : 'on budget', run: () => go(`/accounts/${a.id}`),
        alt: a.closed ? undefined : { label: 'Add transaction', run: () => go(`/accounts/${a.id}?add=1`) },
      })),
      ...(categories?.grouped ?? []).flatMap((g, i) =>
        (g.categories ?? []).map((c): Command => ({
          id: `category:${c.id}`, title: c.name, group: 'Categories', icon: 'budget', accent: g.is_income ? 'var(--group-income)' : groupColor(i), hint: g.name, keywords: g.name,
          run: () => go(`${budgetPath}?focus=${c.id}`), alt: { label: 'Transactions', run: () => go(filtered(cond('category', c.id))) },
        })),
      ),
      ...(payees ?? []).filter((p) => !p.transfer_acct).map((p): Command => ({
        id: `payee:${p.id}`, title: p.name, group: 'Payees', icon: 'payees', accent: accent('payees'), hint: 'Transactions',
        run: () => go(filtered(cond('payee', p.id))), alt: { label: 'Rules', run: () => go(`/rules?payee=${p.id}`) },
      })),
      ...(pages ?? []).map((p): Command => ({ id: `page:${p.id}`, title: p.name, group: 'Reports', icon: 'reports', accent: accent('reports'), hint: 'Dashboard', run: () => go(`/reports?page=${p.id}`) })),
      ...(reports ?? []).map((r): Command => ({ id: `report:${r.id}`, title: r.name, group: 'Reports', icon: 'reports', accent: accent('reports'), hint: 'Saved report', run: () => go(`/reports/custom/${r.id}`) })),
      ...(schedules ?? []).filter((s) => !s.tombstone).map((s): Command => ({
        id: `schedule:${s.id}`, title: names('schedule', s.id), group: 'Schedules', icon: 'schedules', accent: accent('schedules'),
        hint: s.completed ? 'Completed' : s.next_date ? dateShort(s.next_date) : undefined, keywords: names('payee', s._payee), run: () => go(`/schedules?id=${s.id}`),
      })),
      ...((filters ?? []) as (TransactionFilterEntity & { conditions_op?: string })[]).filter((f) => !f.tombstone).map((f): Command => ({
        id: `filter:${f.id}`, title: f.name, group: 'Saved filters', icon: 'filter', accent: accent('accounts'), hint: 'Filter',
        run: () => go(filtered(f.conditions as RuleConditionEntity[], f.conditionsOp ?? f.conditions_op)),
      })),
      ...(tags ?? []).map((t): Command => ({
        id: `tag:${t.id}`, title: `#${t.tag}`, group: 'Tags', icon: 'tags', accent: t.color ?? accent('tags'), hint: 'Transactions', keywords: t.description ?? undefined,
        run: () => go(filtered([{ field: 'notes', op: 'hasTags', value: `#${t.tag}` }])), alt: { label: 'Manage tags', run: () => go('/tags') },
      })),
      // rules that belong to a schedule are reached through the schedule
      ...(rules ?? []).filter((r) => !r.actions.some((a) => a.op === 'link-schedule')).map((r): Command => ({
        id: `rule:${r.id}`, group: 'Rules', icon: 'rules', accent: accent('rules'), run: () => go(`/rules?id=${r.id}`),
        title: `${r.conditions.map((c) => partText(describeCondition(c, names))).join(r.conditionsOp === 'or' ? ' or ' : ', ') || 'Always'} → ${r.actions.map((a) => partText(describeAction(a, names))).join(', ')}`,
      })),
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `go` is a fresh closure each render
  }, [accounts, categories, payees, reports, pages, schedules, filters, rules, tags, names, budgetPath])
}
