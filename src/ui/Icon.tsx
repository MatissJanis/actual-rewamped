import type { ReactNode, SVGProps } from 'react'
import styles from './Icon.module.css'
import { cx } from './cx'

// 24px grid, 1.9 stroke, round caps. Add new icons here in the same style.
const paths = {
  budget: <><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" /><path d="M4 9h13M15.5 14h1" /></>,
  accounts: <><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3 10h18M7 15h3" /></>,
  reports: <path d="M4 19V5M4 19h16M8 15l3.5-4 3 2.5L19 8" />,
  schedules: <><rect x="4" y="5.5" width="16" height="14" rx="2.5" /><path d="M4 10h16M8.5 3.5v3M15.5 3.5v3" /></>,
  settings: <><path d="M5 7h9M18 7h1M5 17h1M10 17h9" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>,
  payees: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 19.5c.8-3.4 3.6-5 7-5s6.2 1.6 7 5" /></>,
  rules: <><circle cx="6" cy="6.5" r="2" /><circle cx="6" cy="17.5" r="2" /><circle cx="18" cy="12" r="2" /><path d="M8 6.5h3a3 3 0 0 1 3 3v0a2.5 2.5 0 0 0 2 2.5M8 17.5h3a3 3 0 0 0 3-3v0a2.5 2.5 0 0 1 2-2.5" /></>,
  tags: <><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h5.9a2 2 0 0 1 1.4.6l6.6 6.6a2 2 0 0 1 0 2.8l-5.4 5.4a2 2 0 0 1-2.8 0L4.6 12.8A2 2 0 0 1 4 11.4z" /><path d="M8.5 8.5h.01" /></>,
  files: <path d="M4 7a2 2 0 0 1 2-2h3.6a2 2 0 0 1 1.5.7L12.5 7H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />,
  more: <path d="M6 12h.01M12 12h.01M18 12h.01" />,
  left: <path d="m14.5 6-6 6 6 6" />,
  right: <path d="m9.5 6 6 6-6 6" />,
  down: <path d="m6 9.5 6 6 6-6" />,
  up: <path d="m6 14.5 6-6 6 6" />,
  search: <><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  check: <path d="m5.5 12.5 4.5 4.5 8.5-10" />,
  close: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  warn: <path d="M12 7v6M12 16.5v.5" />,
  edit: <path d="m5 19 .8-3.8L16.2 4.8a1.9 1.9 0 0 1 2.7 0l.3.3a1.9 1.9 0 0 1 0 2.7L8.8 18.2zM14.5 6.5l3 3" />,
  trash: <path d="M5 7h14M10 4h4M7 7l.8 11a2 2 0 0 0 2 1.9h4.4a2 2 0 0 0 2-1.9L17 7M10 11v5M14 11v5" />,
  sync: <path d="M19 8.5A7.5 7.5 0 0 0 5.6 8M19 4.5v4h-4M5 15.500A7.5 7.5 0 0 0 18.400 16M5 19.500v-4h4" />,
  undo: <path d="M8 5 4 9l4 4M4.500 9H14a5.500 5.500 0 0 1 0 11h-3" />,
  redo: <path d="m16 5 4 4-4 4M19.500 9H10a5.500 5.500 0 0 0 0 11h3" />,
  exit: <path d="M14 5h3a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h9" />,
  sparkle: <path d="M11 4.500 12.600 9a2 2 0 0 0 1.300 1.300L18.500 12l-4.600 1.700a2 2 0 0 0-1.300 1.300L11 19.500l-1.600-4.500A2 2 0 0 0 8.100 13.700L3.500 12l4.600-1.700A2 2 0 0 0 9.400 9zM18.500 4v3M17 5.500h3" />,
  eye: <><path d="M3 12s3.300-6 9-6 9 6 9 6-3.300 6-9 6-9-6-9-6z" /><circle cx="12" cy="12" r="2.500" /></>,
  note: <path d="M6 4.500h9l3.500 3.500v10a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 18V6A1.500 1.500 0 0 1 6 4.500zM8.500 10h7M8.500 14h5" />,
  lock: <><rect x="5" y="10.500" width="14" height="9" rx="2.500" /><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500" /></>,
  filter: <path d="M4.500 6h15M7.500 12h9M10.500 18h3" />,
  calendar: <><rect x="4" y="5.500" width="16" height="14" rx="2.500" /><path d="M4 10h16M8.500 3.500v3M15.500 3.500v3M8.500 14.500h.01M12 14.500h.01" /></>,
  transfer: <path d="M4.500 8.500h14l-3.500-3.500M19.500 15.500h-14l3.500 3.500" />,
  contactless: <path d="M8.500 16a6 6 0 0 0 0-8M12 18.500a10 10 0 0 0 0-13M15.500 21a14 14 0 0 0 0-18" />,
  cloud: <path d="M7 18.500a4.500 4.500 0 0 1-.6-8.960A6 6 0 0 1 18 11a3.750 3.750 0 0 1-.5 7.500z" />,
  download: <path d="M12 4.500v10M7.500 10.500l4.500 4.500 4.500-4.500M5 19.500h14" />,
  upload: <path d="M12 15.500v-10M7.500 9.500 12 5l4.500 4.500M5 19.500h14" />,
  copy: <><rect x="8.500" y="8.500" width="11" height="11" rx="2.500" /><path d="M15.500 8.500V7A2.500 2.500 0 0 0 13 4.500H7A2.500 2.500 0 0 0 4.500 7v6A2.500 2.500 0 0 0 7 15.500h1.500" /></>,
  key: <><circle cx="8" cy="15.500" r="3.500" /><path d="M10.500 13 19 4.500M15.500 8l2.500 2.500" /></>,
  eyeOff: <path d="M4.500 4.500l15 15M10 6.200a8.600 8.600 0 0 1 2-.2c5.700 0 9 6 9 6a15 15 0 0 1-2.600 3.300M6.300 7.800A15 15 0 0 0 3 12s3.300 6 9 6a8.800 8.800 0 0 0 3.400-.7M10.200 10.300a2.500 2.500 0 0 0 3.500 3.500" />,
  star: <path d="m12 4.500 2.300 4.700 5.200.800-3.800 3.600.900 5.100-4.600-2.400-4.600 2.400.900-5.100L4.500 10l5.200-.800z" />,
  merge: <path d="M5 6h3a4 4 0 0 1 4 4v0a2 2 0 0 0 2 2h5M5 18h3a4 4 0 0 0 4-4v0a2 2 0 0 1 2-2M16.500 9l3 3-3 3" />,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof paths

type Props = { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>

/** Decorative by default (aria-hidden). The control it sits in carries the accessible name. */
export function Icon({ name, size = 18, className, ...rest }: Props) {
  return (
    <svg className={cx(styles.icon, className)} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...rest}>
      {paths[name]}
    </svg>
  )
}

/** The brand mark. Takes the current accent colour. */
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg className={styles.logo} width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="3" y="5" width="26" height="17" rx="5" fill="currentColor" opacity=".35" />
      <rect x="3" y="10" width="26" height="17" rx="5" fill="currentColor" />
      <circle cx="23" cy="18.5" r="2.4" fill="var(--surface)" />
    </svg>
  )
}
