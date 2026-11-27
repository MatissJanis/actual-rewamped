import { Radio, RadioGroup } from 'react-aria-components'
import styles from './editor.module.css'

type Props<K extends string> = { 'aria-label': string; items: readonly { id: K; label: string }[]; value: K; onChange: (value: K) => void; isDisabled?: boolean }

/** A few exclusive choices as one pill. Arrow keys move between them. */
export function Segmented<K extends string>({ items, value, onChange, ...rest }: Props<K>) {
  return (
    <RadioGroup {...rest} orientation="horizontal" value={value} onChange={(v) => onChange(v as K)} className={styles.segmented}>
      {items.map((i) => <Radio key={i.id} value={i.id} className={styles.segment}>{i.label}</Radio>)}
    </RadioGroup>
  )
}
