import { Dialog, DialogTrigger, Popover as AriaPopover } from 'react-aria-components'
import type { PopoverProps } from 'react-aria-components'
import type { ReactNode } from 'react'
import styles from './Popover.module.css'
import { cx } from './cx'

/** Wrap a Button and a Popover: pressing the button opens the popover. */
export const PopoverTrigger = DialogTrigger

type Props = Omit<PopoverProps, 'children' | 'className'> & {
  /** Names the popover for screen readers. */
  'aria-label': string
  /** Content, or a function that receives `close`. */
  children: ReactNode | ((close: () => void) => ReactNode)
  className?: string
}

/** A floating panel anchored to its trigger. Prefer this (or inline editing) over a Dialog. */
export function Popover({ children, className, 'aria-label': label, ...rest }: Props) {
  return (
    <AriaPopover offset={8} {...rest} className={cx(styles.popover, className)}>
      <Dialog aria-label={label} className={styles.body}>
        {({ close }) => (typeof children === 'function' ? children(close) : children)}
      </Dialog>
    </AriaPopover>
  )
}
