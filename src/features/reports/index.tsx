import type { ReactNode } from 'react'
import type { RouteObject } from 'react-router'
import { section } from '../../app/sections'

// Loaded on demand; see features/budget/index.tsx. The formula engine and the experimental reports are chunks of their own.
const keyed = <M,>(load: () => Promise<M>, pick: (m: M) => () => ReactNode) => async () => {
  const [m, { Keyed }] = await Promise.all([load(), import('./parts')])
  return { element: <Keyed of={pick(m)} /> }
}
const more = () => import('./MoreReports')

export const routes: RouteObject[] = [
  {
    path: 'reports',
    handle: section('reports'),
    children: [
      { index: true, lazy: () => import('./Dashboard').then((m) => ({ Component: m.Dashboard })) },
      { path: 'net-worth/:id', lazy: keyed(() => import('./NetWorth'), (m) => m.NetWorthScreen) },
      { path: 'cash-flow/:id', lazy: keyed(() => import('./CashFlow'), (m) => m.CashFlowScreen) },
      { path: 'spending/:id', lazy: keyed(() => import('./Spending'), (m) => m.SpendingScreen) },
      { path: 'summary/:id', lazy: keyed(() => import('./Summary'), (m) => m.SummaryScreen) },
      { path: 'calendar/:id', lazy: keyed(() => import('./Calendar'), (m) => m.CalendarScreen) },
      { path: 'formula/:id', lazy: keyed(() => import('./Formula'), (m) => m.FormulaScreen) },
      { path: 'budget-analysis/:id', lazy: keyed(more, (m) => m.BudgetAnalysisScreen) },
      { path: 'forecast/:id', lazy: keyed(more, (m) => m.ForecastScreen) },
      { path: 'sankey/:id', lazy: keyed(more, (m) => m.SankeyScreen) },
      { path: 'crossover/:id', lazy: keyed(more, (m) => m.CrossoverScreen) },
      { path: 'age-of-money/:id', lazy: keyed(more, (m) => m.AgeOfMoneyScreen) },
      { path: 'custom/:id', lazy: keyed(() => import('./Custom'), (m) => m.CustomScreen) },
    ],
  },
]
