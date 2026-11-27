import type { RouteObject } from 'react-router'
import { section } from '../../app/sections'

// Loaded on demand; see features/budget/index.tsx.
export const routes: RouteObject[] = [{ path: 'settings', handle: section('settings'), lazy: () => import('./SettingsScreen').then((m) => ({ Component: m.SettingsScreen })) }]
