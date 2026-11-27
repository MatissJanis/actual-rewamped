import type { RouteObject } from 'react-router'
import { section } from '../../app/sections'

// Screens load on demand (route `lazy`), so each feature is its own chunk. The router waits for the chunk before it
// commits the navigation, which keeps the view transition between screens intact.
type View = 'all' | 'on-budget' | 'off-budget' | 'uncategorized'
const screen = (view?: View) => () => import('./AccountScreen').then((m) => ({ element: <m.AccountScreen view={view} /> }))

export const routes: RouteObject[] = [
  {
    path: 'accounts',
    handle: section('accounts'),
    children: [
      { index: true, lazy: screen('all') },
      { path: 'on-budget', lazy: screen('on-budget') },
      { path: 'off-budget', lazy: screen('off-budget') },
      { path: 'uncategorized', lazy: screen('uncategorized') },
      { path: 'bank-sync', lazy: () => import('./banksync/BankSyncScreen').then((m) => ({ Component: m.BankSyncScreen })) },
      { path: ':id', lazy: screen() },
      { path: ':id/import', lazy: () => import('./import/ImportScreen').then((m) => ({ Component: m.ImportScreen })) },
    ],
  },
]
