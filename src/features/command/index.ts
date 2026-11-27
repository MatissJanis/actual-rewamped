// The command bar (Cmd/Ctrl+K), app-wide keyboard shortcuts and the shortcuts help sheet.
//
// The whole contract for other features:
//   useCommands([{ id: 'budget.copy-last-month', title: 'Copy last month', icon: 'copy', shortcut: 'mod+e', run: () => ... }])
// While the calling component is mounted its commands lead the command bar ("On this screen"), their shortcuts work
// app-wide (never while typing, or inside a table, menu or dialog), and the help sheet lists them. See `Command` for the fields.
export { useCommands, openCommandBar, openShortcuts } from './registry'
export type { Command, Page } from './registry'
export { CommandHost } from './CommandHost'
