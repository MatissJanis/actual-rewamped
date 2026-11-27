import type { RouteObject } from 'react-router'

// The picker is shown by the root gate (src/app/Root.tsx) whenever no budget is open, so it needs no route.
// Add routes here for screens that exist while a budget is open (file manager, sync server settings).
export const routes: RouteObject[] = []
