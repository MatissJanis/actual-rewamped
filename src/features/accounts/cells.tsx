import { useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { CSSProperties, ReactNode } from 'react'
import styles from './TransactionTable.module.css'

export type Move = 'next' | 'prev' | 'down' | 'up' | 'stay' | 'none'

const inOverlay = (el: Element | null) => !!el?.closest('[role="dialog"], [role="listbox"], [data-trigger]')

/**
 * Wraps whichever control edits a cell and gives them all the same spreadsheet keys:
 * Tab / Shift+Tab commit and move sideways, Enter commits and moves down, Esc leaves without changing anything.
 * Moving happens inside the key press itself, so whatever is typed next lands in the next cell however fast it comes.
 */
export function EditorShell({ children, onMove, arrows }: { children: ReactNode; onMove: (move: Move) => void; /** Up and down arrows also move (text and amount cells). */ arrows?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const left = useRef(false)
  const typed = useRef(false)

  useLayoutEffect(() => {
    const input = ref.current?.querySelector('input')
    input?.focus()
    input?.select()
  }, [])

  const blur = () => {
    left.current = true
    const el = document.activeElement
    if (el instanceof HTMLElement && ref.current?.contains(el)) el.blur() // text and date editors commit what was typed here
  }

  return (
    <div
      ref={ref}
      className={styles.editor}
      onKeyDownCapture={(e) => {
        if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
        if (e.key === 'Escape') {
          // Let the control undo its own text first (the date and picker inputs do), then leave.
          e.currentTarget.dataset.cancel = ''
          return void setTimeout(() => {
            blur()
            onMove('stay')
          })
        }
        const move: Move | null = e.key === 'Tab' ? (e.shiftKey ? 'prev' : 'next') : e.key === 'Enter' || (arrows && e.key === 'ArrowDown') ? 'down' : arrows && e.key === 'ArrowUp' ? 'up' : null
        if (!move) return
        e.preventDefault()
        e.stopPropagation() // the shell finishes the edit itself, so the control must not also act on the key
        pickOption(e.currentTarget, typed.current)
        blur()
        flushSync(() => onMove(move))
      }}
      onInput={() => (typed.current = true)}
      onBlur={(e) => {
        if (left.current || ref.current?.contains(e.relatedTarget) || inOverlay(e.relatedTarget)) return
        left.current = true
        onMove('none')
      }}
    >
      {children}
    </div>
  )
}

/**
 * Commit an open picker list the way its own Enter would: the row you arrowed to, or, when you typed and did not arrow,
 * the first match (typing "gro" then Tab picks "Groceries"; a name nobody has creates the payee).
 */
function pickOption(shell: HTMLElement, typed: boolean) {
  const input = shell.querySelector<HTMLInputElement>('input[role="combobox"]')
  if (!input || input.getAttribute('aria-expanded') !== 'true') return
  const focused = document.getElementById(input.getAttribute('aria-activedescendant') || '\u0000')
  if (focused) return focused.click()
  if (!typed || input.value.trim() === '') return
  const list = document.getElementById(input.getAttribute('aria-controls') ?? '')
  list?.querySelector<HTMLElement>('[role="option"]:not([aria-disabled="true"])')?.click()
}

type TextProps = { value: string; onCommit: (text: string) => void; 'aria-label': string; placeholder?: string; numeric?: boolean }

/** A plain text cell editor. Commits on blur (the shell blurs it on Enter and Tab); Esc marks the shell cancelled first. */
export function TextEditor({ value, onCommit, numeric, ...rest }: TextProps) {
  return (
    <input
      {...rest}
      className={numeric ? `${styles.input} ${styles.numeric}` : styles.input}
      defaultValue={value}
      autoComplete="off"
      inputMode={numeric ? 'decimal' : undefined}
      onBlur={(e) => !e.currentTarget.closest('[data-cancel]') && e.currentTarget.value !== value && onCommit(e.currentTarget.value)}
    />
  )
}

/** Notes with their #tags as coloured chips. A doubled `##` is an escaped hash, as in Actual. */
export function Notes({ text, colors, onTag }: { text: string; colors: Map<string, string | null | undefined>; onTag?: (tag: string) => void }) {
  const parts = text.split(/(?<!#)(#[^#\s]+)/g)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 ? (
          <button
            key={i}
            type="button"
            className={styles.tag}
            style={colors.get(part.slice(1)) ? ({ '--g': colors.get(part.slice(1)) } as CSSProperties) : undefined}
            aria-label={`Filter by tag ${part}`}
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation()
              onTag?.(part)
            }}
          >
            {part}
          </button>
        ) : (
          part.replace(/##/g, '#')
        ),
      )}
    </>
  )
}
