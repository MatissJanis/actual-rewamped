import type { RouteObject } from 'react-router'
import { section } from '../../app/sections'

// The engine's `schedules-offline` event is surfaced app-wide by features/files/EngineNotices.
// Loaded on demand; see features/budget/index.tsx.
export const routes: RouteObject[] = [{ path: 'schedules', handle: section('schedules'), lazy: () => import('./SchedulesScreen').then((m) => ({ Component: m.SchedulesScreen })) }]
