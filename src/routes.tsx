import { Navigate, createBrowserRouter } from 'react-router'
import type { RouteObject } from 'react-router'
import { Root } from './app/Root'
import { ScreenError } from './app/ScreenError'
import { routes as accounts } from './features/accounts'
import { routes as budget } from './features/budget'
import { routes as files } from './features/files'
import { routes as payees } from './features/payees'
import { routes as reports } from './features/reports'
import { routes as rules } from './features/rules'
import { routes as schedules } from './features/schedules'
import { routes as settings } from './features/settings'
import { routes as tags } from './features/tags'
import { EmptyState, Pane } from './ui'

// Each feature folder owns its routes. Add screens there, not here.
export const router = createBrowserRouter([
  {
    element: <Root />,
    hydrateFallbackElement: <></>, // screens are lazy; the gate in Root shows the splash until the first one is in
    children: [
      {
        errorElement: <ScreenError />,
        children: [
          { index: true, element: <Navigate to="/budget" replace /> },
          ...budget,
          ...accounts,
          ...reports,
          ...schedules,
          ...payees,
          ...rules,
          ...tags,
          ...settings,
          ...files,
          { path: '*', element: <Pane main><EmptyState icon="search" title="Nothing lives here">That address does not match a screen. Pick one from the bar above.</EmptyState></Pane> },
        ],
      },
    ],
  },
])

const screens: RouteObject[] = [...budget, ...accounts, ...reports, ...schedules, ...payees, ...rules, ...tags, ...settings, ...files]
// Safari has no requestIdleCallback.
const idle = () => new Promise<void>((done) => ('requestIdleCallback' in window ? requestIdleCallback(() => done(), { timeout: 2000 }) : setTimeout(done, 200)))

/**
 * Fetch every screen's chunk while the app sits idle (it starts during the engine's own start-up), one at a time, so the
 * first visit to a screen does not wait for its code after the click.
 */
async function warmScreens(routes: RouteObject[]) {
  for (const route of routes) {
    if (typeof route.lazy === 'function') {
      await idle()
      await (route.lazy as () => Promise<unknown>)().catch(() => {})
    }
    if (route.children) await warmScreens(route.children)
  }
}
void warmScreens(screens)
