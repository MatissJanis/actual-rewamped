import { Button as AriaButton } from 'react-aria-components'
import type { ButtonProps } from 'react-aria-components'
import type { ReactNode } from 'react'
import styles from './Button.module.css'
import { cx } from './cx'

type Props = Omit<ButtonProps, 'className' | 'children'> & {
  /** accent: the one primary action. ghost: default. quiet: no chrome until hover. danger: destructive. onColor: sits on a gradient card. */
  variant?: 'accent' | 'ghost' | 'quiet' | 'danger' | 'onColor'
  size?: 'sm' | 'md'
  /** Square, for a lone icon. Give it an `aria-label`. */
  iconOnly?: boolean
  className?: string
  children?: ReactNode
}

/** `isPending` shows a spinner and blocks presses. `isDisabled` greys it out. */
export function Button({ variant = 'ghost', size = 'md', iconOnly, className, children, ...rest }: Props) {
  return (
    <AriaButton {...rest} className={cx(styles.button, styles[variant], styles[size], iconOnly && styles.iconOnly, className)}>
      {({ isPending }) => (
        <>
          {isPending && <span className={styles.spinner} aria-hidden="true" />}
          {children}
        </>
      )}
    </AriaButton>
  )
}
