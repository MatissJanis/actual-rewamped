import type { RouteObject } from 'react-router'
import { section } from '../../app/sections'

// Screens load on demand (route `lazy`), so each feature is its own chunk. The router waits for the chunk before it
// commits the navigation, which keeps the view transition between screens intact.
const screen = () => import('./BudgetScreen').then((m) => ({ Component: m.BudgetScreen }))

export const routes: RouteObject[] = [
  {
    path: 'budget',
    handle: section('budget'),
    children: [
      { index: true, lazy: screen },
      { path: ':month', lazy: screen },
    ],
  },
]
