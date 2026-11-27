import { useEffect, useRef } from 'react'
import { CommandBar } from './CommandBar'
import { useGlobalCommands } from './commands'
import { chord, isOpen, registeredCommands, runCommand, setOpen } from './registry'
import { Shortcuts } from './Shortcuts'

// Places where a plain key already means something: typing, grids, pickers, menus, dialogs.
const BUSY = 'input, textarea, select, [contenteditable], [role=table], [role=grid], [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [role=radiogroup], [role=tablist], [role=slider], [role=application]'

/** Mounted once by the shell: the command bar, the shortcuts sheet, and the one listener behind every app-wide shortcut. */
export function CommandHost() {
  const global = useGlobalCommands()
  const latest = useRef(global)
  useEffect(() => {
    latest.current = global
  })

  useEffect(() => {
    let prefix = ''
    let timer = 0
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
      const key = chord(e)
      const inOverlay = e.target instanceof Element && !!e.target.closest('[role=dialog], [role=alertdialog], [role=menu], [role=listbox]')
      if (key === 'mod+k') {
        // works while typing too; stays out of the way of an open dialog, menu or picker
        // (the bar itself, still fading out after running a command, is not in the way: Cmd+K right then reopens it)
        if (isOpen() !== 'bar' && inOverlay && !(e.target as Element).closest('[aria-label="Command bar"]')) return
        e.preventDefault()
        return setOpen(isOpen() === 'bar' ? null : 'bar')
      }
      clearTimeout(timer)
      const first = prefix
      prefix = ''
      if (isOpen() || (e.target instanceof Element && e.target.closest(BUSY))) return
      const commands = [...registeredCommands(), ...latest.current].filter((c) => c.shortcut && !c.passive && (c.when?.() ?? true))
      const hit = (first && commands.find((c) => c.shortcut === `${first} ${key}`)) || commands.find((c) => c.shortcut === key)
      if (hit) {
        e.preventDefault()
        if (hit.page) setOpen('bar') // ponytail: a shortcut on a two-step command just opens the bar; none exist today
        else runCommand(hit)
      } else if (commands.some((c) => c.shortcut!.startsWith(`${key} `))) {
        prefix = key // first key of a sequence such as "g b"
        timer = window.setTimeout(() => (prefix = ''), 1500)
      }
    }
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('keydown', onKey)
      clearTimeout(timer)
    }
  }, [])

  return (
    <>
      <CommandBar global={global} />
      <Shortcuts global={global} />
    </>
  )
}
