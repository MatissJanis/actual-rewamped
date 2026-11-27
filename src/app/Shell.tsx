import { useEffect, useLayoutEffect, useState } from 'react'
import { runScheduleService } from '../features/schedules/words'
import { Button, RouterProvider } from 'react-aria-components'
import { Outlet, useHref, useLocation, useMatches } from 'react-router'
import { closeBudget, exportBudget, onUndoKey, redo, undo, useBudgetFile, usePrivacy, usePrivacyAttribute } from '../data'
import { CommandHost, openCommandBar, openShortcuts } from '../features/command'
import { Keys } from '../features/command/Keys'
import { EngineNotices } from '../features/files/EngineNotices'
import { SyncChip } from '../features/files/SyncChip'
import { Button as KitButton, Icon, Logo, Menu, MenuGroup, MenuItem, MenuSeparator, MenuTrigger, setDirection, toast, useGo, usePhone } from '../ui'
import { AccountsPanel } from './AccountsPanel'
import { Nav } from './Nav'
import styles from './Shell.module.css'
import type { SectionId } from './sections'

const mac = /Mac|iPhone|iPad/.test(navigator.platform)
const keys = (k: string, shift = false) => (mac ? `${shift ? '⇧' : ''}⌘${k}` : `Ctrl+${shift ? 'Shift+' : ''}${k}`)

function Brand() {
  const { data: file } = useBudgetFile()
  const [hidden, togglePrivacy] = usePrivacy()
  const fail = (e: unknown) => toast((e as { message?: string } | null)?.message || 'That did not work', { tone: 'error' })
  return (
    <MenuTrigger>
      <Button className={styles.brand} aria-label={`Actual. ${file?.budgetName ?? 'Budget'} menu`}>
        <Logo />
        <span className={styles.brandName}>Actual</span>
        <Icon name="down" size={14} className={styles.brandChevron} />
      </Button>
      <Menu>
        <MenuGroup title={file?.budgetName ?? 'Budget'}>
          <MenuItem icon="undo" hint={keys('Z')} onAction={() => void undo()}>Undo</MenuItem>
          <MenuItem icon="redo" hint={keys('Z', true)} onAction={() => void redo()}>Redo</MenuItem>
          <MenuItem icon={hidden ? 'eye' : 'eyeOff'} hint={keys('P', true)} onAction={() => void togglePrivacy()}>{hidden ? 'Show amounts' : 'Hide amounts'}</MenuItem>
          <MenuSeparator />
          <MenuItem icon="search" hint={keys('K')} onAction={openCommandBar}>Search and commands</MenuItem>
          <MenuItem icon="key" hint="?" onAction={openShortcuts}>Keyboard shortcuts</MenuItem>
          <MenuItem icon="settings" href="/settings">Settings</MenuItem>
          <MenuItem icon="download" onAction={() => exportBudget(file?.budgetName ?? 'budget').then(() => toast('Export downloaded')).catch(fail)}>Export budget</MenuItem>
          <MenuSeparator />
          <MenuItem icon="exit" onAction={() => closeBudget().catch(fail)}>Switch budget</MenuItem>
        </MenuGroup>
      </Menu>
    </MenuTrigger>
  )
}

/** The chrome around every screen once a budget is open: brand, pill nav, sync chip, accounts panel, content. */
export function Shell() {
  // Scheduled transactions post once a day when a budget opens (the engine only does this itself after a server sync).
  useEffect(() => void runScheduleService().catch(() => {}), [])

  const go = useGo()
  // Narrow windows: the accounts panel is a drawer (closed by any navigation). Phones: it is the Accounts tab's first screen.
  const phone = usePhone()
  const { pathname, search, key } = useLocation()
  const [panel, setPanel] = useState(false)
  const [seenKey, setSeenKey] = useState(key)
  if (seenKey !== key) {
    setSeenKey(key)
    setPanel(false)
  }
  const accountsHome = phone && pathname === '/accounts' && !search
  // The deepest matched route with `handle: section(...)` decides the nav highlight and the accent colour.
  const current = (useMatches().findLast((m) => (m.handle as { section?: SectionId } | undefined)?.section)?.handle as { section: SectionId } | undefined)?.section ?? 'budget'

  useLayoutEffect(() => {
    document.documentElement.dataset.section = current
  }, [current])
  useEffect(() => {
    const onPop = () => setDirection('nav')
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  // App-wide shortcuts: undo / redo, and Shift+Cmd/Ctrl+P for privacy mode.
  const [, togglePrivacy] = usePrivacy()
  usePrivacyAttribute()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        void togglePrivacy()
      } else if (e.key === 'Escape' && panel) setPanel(false)
      else onUndoKey(e)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  return (
    <RouterProvider navigate={(to) => go(to)} useHref={useHref}>
      <header className={styles.bar}>
        <div className={styles.lead}>
          <Brand />
          <KitButton iconOnly className={styles.panelToggle} aria-label="Accounts" aria-expanded={panel} onPress={() => setPanel(!panel)}><Icon name="accounts" /></KitButton>
        </div>
        <Nav current={current} />
        <div className={styles.trail}>
          <KitButton variant="quiet" className={styles.search} aria-label="Search and commands" onPress={openCommandBar}><Icon name="search" size={16} /><Keys of="mod+k" /></KitButton>
          <SyncChip />
        </div>
      </header>
      <EngineNotices />
      <CommandHost />
      <div className={styles.shell} data-panel={panel || undefined}>
        {!phone && <AccountsPanel />}
        {panel && <button type="button" className={styles.scrim} aria-label="Close accounts" onClick={() => setPanel(false)} />}
        <main className={styles.view}>
          {accountsHome ? <AccountsPanel home /> : <Outlet />}
        </main>
      </div>
    </RouterProvider>
  )
}
