import { Tooltip as AriaTooltip, TooltipTrigger } from 'react-aria-components'
import type { TooltipProps } from 'react-aria-components'
import type { ReactElement, ReactNode } from 'react'
import styles from './Tooltip.module.css'

type Props = { label: ReactNode; placement?: TooltipProps['placement']; /** One focusable element, e.g. a Button. */ children: ReactElement }

/** A hint on hover and keyboard focus. Not a replacement for `aria-label` on icon buttons. */
export function Tooltip({ label, placement = 'top', children }: Props) {
  return (
    <TooltipTrigger delay={500} closeDelay={0}>
      {children}
      <AriaTooltip placement={placement} offset={8} className={styles.tooltip}>{label}</AriaTooltip>
    </TooltipTrigger>
  )
}
