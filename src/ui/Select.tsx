import { Button, Label, ListBox, ListBoxItem, Popover, Select as AriaSelect, SelectValue } from 'react-aria-components'
import type { Key } from 'react-aria-components'
import { Icon } from './Icon'
import menu from './Menu.module.css'
import popover from './Popover.module.css'
import styles from './Select.module.css'
import { cx } from './cx'

type Props<K extends Key> = {
  /** Visible label. Without one, pass `aria-label`. */
  label?: string
  'aria-label'?: string
  items: { id: K; label: string }[]
  value: K | null
  onChange: (value: K) => void
  placeholder?: string
  isDisabled?: boolean
  className?: string
}

export function Select<K extends Key>({ label, items, value, onChange, placeholder, className, ...rest }: Props<K>) {
  return (
    <AriaSelect {...rest} selectedKey={value} onSelectionChange={(k) => k != null && onChange(k as K)} placeholder={placeholder} className={cx(styles.select, className)}>
      {label && <Label className={styles.label}>{label}</Label>}
      <Button className={styles.trigger}>
        <SelectValue className={styles.value} />
        <Icon name="down" size={16} />
      </Button>
      <Popover offset={6} className={cx(popover.popover, styles.popover)}>
        <ListBox items={items} className={menu.menu}>
          {(item) => (
            <ListBoxItem id={item.id} textValue={item.label} className={cx(menu.item, styles.option)}>
              <span className={menu.label}>{item.label}</span>
              <Icon name="check" size={16} className={styles.tick} />
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </AriaSelect>
  )
}
