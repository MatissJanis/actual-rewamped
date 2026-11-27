import type { RouteObject } from 'react-router'
import { section } from '../../app/sections'

// Loaded on demand; see features/budget/index.tsx.
export const routes: RouteObject[] = [{ path: 'rules', handle: section('rules'), lazy: () => import('./RulesScreen').then((m) => ({ Component: m.RulesScreen })) }]
