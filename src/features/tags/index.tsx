import type { RouteObject } from 'react-router'
import { section } from '../../app/sections'

// Loaded on demand; see features/budget/index.tsx.
export const routes: RouteObject[] = [{ path: 'tags', handle: section('tags'), lazy: () => import('./TagsScreen').then((m) => ({ Component: m.TagsScreen })) }]
