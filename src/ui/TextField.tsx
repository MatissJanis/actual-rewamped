import { FieldError, Input, Label, SearchField as AriaSearchField, Text, TextField as AriaTextField } from 'react-aria-components'
import type { SearchFieldProps, TextFieldProps } from 'react-aria-components'
import { Icon } from './Icon'
import styles from './TextField.module.css'
import { cx } from './cx'

type Props = Omit<TextFieldProps, 'className'> & {
  /** Visible label. Without one, pass `aria-label`. */
  label?: string
  description?: string
  /** Shown instead of the description while `isInvalid`. */
  errorMessage?: string
  placeholder?: string
  className?: string
}

export function TextField({ label, description, errorMessage, placeholder, className, ...rest }: Props) {
  return (
    <AriaTextField {...rest} className={cx(styles.field, className)}>
      {label && <Label className={styles.label}>{label}</Label>}
      <Input className={styles.input} placeholder={placeholder} />
      {description && !rest.isInvalid && <Text slot="description" className={styles.hint}>{description}</Text>}
      <FieldError className={styles.error}>{errorMessage}</FieldError>
    </AriaTextField>
  )
}

type SearchProps = Omit<SearchFieldProps, 'className'> & { placeholder?: string; className?: string }

/** The pill search box. Needs an `aria-label`. Esc clears it. */
export function SearchField({ placeholder, className, ...rest }: SearchProps) {
  return (
    <AriaSearchField {...rest} className={cx(styles.search, className)}>
      <Icon name="search" className={styles.searchIcon} />
      <Input className={styles.searchInput} placeholder={placeholder} />
    </AriaSearchField>
  )
}
