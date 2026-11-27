import { Checkbox as AriaCheckbox, Switch as AriaSwitch } from 'react-aria-components'
import type { CheckboxProps, SwitchProps } from 'react-aria-components'
import type { ReactNode } from 'react'
import { Icon } from './Icon'
import styles from './Switch.module.css'
import { cx } from './cx'

/** On/off. `children` is the visible label (on the left); without one, pass `aria-label`. */
export function Switch({ children, className, ...rest }: Omit<SwitchProps, 'children' | 'className'> & { children?: ReactNode; className?: string }) {
  return (
    <AriaSwitch {...rest} className={cx(styles.switch, className)}>
      {children && <span className={styles.label}>{children}</span>}
      <span className={styles.track} />
    </AriaSwitch>
  )
}

/** A round tick box. `children` is the visible label; without one, pass `aria-label`. */
export function Checkbox({ children, className, ...rest }: Omit<CheckboxProps, 'children' | 'className'> & { children?: ReactNode; className?: string }) {
  return (
    <AriaCheckbox {...rest} className={cx(styles.checkbox, className)}>
      {({ isIndeterminate }) => (
        <>
          <span className={styles.box}><Icon name={isIndeterminate ? 'minus' : 'check'} size={14} /></span>
          {children && <span>{children}</span>}
        </>
      )}
    </AriaCheckbox>
  )
}
