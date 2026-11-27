import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { Button } from 'react-aria-components'
import { Icon, Link, Menu, MenuItem, MenuTrigger, reducedMotion, token, useGo } from '../ui'
import styles from './Nav.module.css'
import { sections } from './sections'
import type { SectionId } from './sections'

const primary = sections.filter((s) => s.primary)
const secondary = sections.filter((s) => !s.primary)
let easing: string | undefined

/** The floating pill. Four main areas plus a "More" tab that holds the rest and takes the name of whichever one is open. */
export function Nav({ current }: { current: SectionId }) {
  const here = secondary.find((s) => s.id === current)
  const index = here ? primary.length : primary.findIndex((s) => s.id === current)
  const indicator = useRef<HTMLSpanElement>(null)
  const first = useRef(true)
  const pressed = useRef(false)
  const go = useGo()

  useEffect(() => {
    if (first.current) return void (first.current = false)
    if (reducedMotion()) return
    // Read once: asking for a token makes the browser style the whole page on the spot, and here that is the screen just built.
    easing ??= token('--ease-out')
    indicator.current?.animate([{ scale: '1 1' }, { scale: '1.22 0.86', offset: 0.35 }, { scale: '1 1' }], { duration: 500, easing })
  }, [index])

  return (
    <nav className={styles.pill} aria-label="Main" style={{ '--i': index } as CSSProperties}>
      <span ref={indicator} className={styles.indicator} />
      {primary.map((s) => (
        <Link
          key={s.id}
          to={s.path}
          className={styles.tab}
          aria-current={s.id === current ? 'page' : undefined}
          // A mouse press on a tab switches at once instead of on release: the time a click is held down (a tenth of a second
          // or so) was dead time before every switch. Touch, keyboard and modified clicks keep the ordinary click.
          onPointerDown={(e) => {
            pressed.current = e.pointerType === 'mouse' && e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
            if (pressed.current && s.id !== current) go(s.path)
          }}
          onClick={(e) => {
            if (pressed.current) e.preventDefault() // already there
            pressed.current = false
          }}
        >
          <Icon name={s.icon} />
          {s.label}
        </Link>
      ))}
      <MenuTrigger>
        <Button className={styles.tab} aria-current={here ? 'page' : undefined} aria-label={here ? `${here.label}. More sections` : 'More sections'}>
          <Icon name={here?.icon ?? 'more'} />
          {here?.label ?? 'More'}
          <Icon name="down" size={14} className={styles.chevron} />
        </Button>
        <Menu placement="bottom end">
          {secondary.map((s) => (
            <MenuItem key={s.id} href={s.path} icon={s.icon} aria-current={s.id === current ? 'page' : undefined}>
              {s.label}
            </MenuItem>
          ))}
        </Menu>
      </MenuTrigger>
    </nav>
  )
}
