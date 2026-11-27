import { Header, Menu as AriaMenu, MenuItem as AriaMenuItem, MenuSection, MenuTrigger, Popover, Separator } from 'react-aria-components'
import type { MenuItemProps, MenuProps, PopoverProps } from 'react-aria-components'
import type { ReactNode } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import styles from './Menu.module.css'
import popover from './Popover.module.css'
import { cx } from './cx'

/** Wrap a Button and a Menu: pressing the button opens the menu. */
export { MenuTrigger }

type Props<T> = MenuProps<T> & { placement?: PopoverProps['placement'] }

export function Menu<T extends object>({ placement = 'bottom start', className, ...rest }: Props<T>) {
  return (
    <Popover placement={placement} offset={8} className={popover.popover}>
      <AriaMenu {...rest} className={cx(styles.menu, typeof className === 'string' && className)} />
    </Popover>
  )
}

type ItemProps = Omit<MenuItemProps, 'children' | 'className'> & {
  icon?: IconName
  /** Destructive action. */
  danger?: boolean
  /** Right-aligned hint, such as a shortcut. */
  hint?: ReactNode
  children: ReactNode
}

/** `onAction` runs it; `href` navigates in-app (with a view transition). */
export function MenuItem({ icon, danger, hint, children, ...rest }: ItemProps) {
  return (
    <AriaMenuItem {...rest} textValue={typeof children === 'string' ? children : rest.textValue} className={cx(styles.item, danger && styles.danger)}>
      {icon && <Icon name={icon} />}
      <span className={styles.label}>{children}</span>
      {hint && <span className={styles.hint}>{hint}</span>}
    </AriaMenuItem>
  )
}

export function MenuSeparator() {
  return <Separator className={styles.separator} />
}

/** A titled group of items. */
export function MenuGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <MenuSection className={styles.section}>
      <Header className={styles.header}>{title}</Header>
      {children}
    </MenuSection>
  )
}
