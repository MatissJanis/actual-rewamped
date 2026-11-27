import type { RouteObject } from 'react-router'
import { section } from '../../app/sections'

// Loaded on demand; see features/budget/index.tsx.
export const routes: RouteObject[] = [{ path: 'payees', handle: section('payees'), lazy: () => import('./PayeesScreen').then((m) => ({ Component: m.PayeesScreen })) }]
