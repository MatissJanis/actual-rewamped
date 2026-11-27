import type { IconName } from '../ui'

/** Top-level areas. Each owns an accent colour (`--accent-<id>` in tokens.css) and a feature folder. */
export const sections = [
  { id: 'budget', label: 'Budget', icon: 'budget', path: '/budget', primary: true },
  { id: 'accounts', label: 'Accounts', icon: 'accounts', path: '/accounts', primary: true },
  { id: 'reports', label: 'Reports', icon: 'reports', path: '/reports', primary: true },
  { id: 'schedules', label: 'Schedules', icon: 'schedules', path: '/schedules', primary: true },
  { id: 'payees', label: 'Payees', icon: 'payees', path: '/payees', primary: false },
  { id: 'rules', label: 'Rules', icon: 'rules', path: '/rules', primary: false },
  { id: 'tags', label: 'Tags', icon: 'tags', path: '/tags', primary: false },
  { id: 'settings', label: 'Settings', icon: 'settings', path: '/settings', primary: false },
] as const satisfies { id: string; label: string; icon: IconName; path: string; primary: boolean }[]

export type SectionId = (typeof sections)[number]['id']

/** Put this on a feature's top route (`handle: section('reports')`) so the shell knows where it is. */
export const section = (id: SectionId) => ({ section: id })
