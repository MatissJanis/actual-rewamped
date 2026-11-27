# Parity with Actual Budget

Status: `[ ]` missing, `[~]` partial, `[x]` done. Keep this honest.

## Foundation
- [x] App shell: pill nav, accounts panel, panes, screen transitions
- [x] Design tokens and UI primitives
- [x] Engine data layer (queries, mutations, live updates)
- [x] Undo / redo (Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z, Actual menu; toast names what changed; text inputs keep native undo. The engine cannot undo the very first save of a setting and says so)
- [x] Notifications (toasts) and error surfaces (toasts, mutation errors, and persistent dismissible notices with actions for engine events and sync problems)
- [~] Command bar (Cmd+K) and keyboard shortcuts (bar: fuzzy search over screens, accounts, categories, payees, saved reports, dashboard pages, schedules, saved filters, rules, tags and actions, with recents, two-step commands and a second action on Cmd/Ctrl+Enter; app-wide shortcuts: `g` then a letter for sections, `?` help sheet, Left / Right / 0 for budget months, `t` add transaction; features register their own with `useCommands` (budget, accounts and the reports dashboard do); a search button with the Cmd+K hint sits beside the sync chip. Not done: Actual's Ctrl+O, Ctrl+B and Ctrl+I are left to the browser)
- [x] Dark theme (Dark and Midnight token sets in `tokens.css`; System follows the device live; switching cross-fades colours; all colours route through tokens. Checked in the browser at 1440 only; Sankey, crossover, forecast, formula, budget analysis, age of money and custom report screens and the bank-sync linked states were not looked at in dark)
- [~] Mobile and narrow layouts (down to 360px. Up to 1000px the accounts panel is a drawer; up to 700px the pill is a bottom tab bar, Accounts opens on the account cards, menus / popovers / dialogs are bottom sheets, and every list is stacked rows. Phone budget: name, meter, budgeted or spent (tap the column header to swap) and balance, amount sheet with the fill-in actions, row menu on the name. Phone transactions: day-grouped virtualised list on the same paged queries, clear in place, editor sheet for add / edit / split / transfer / duplicate / delete. Not on phones: multi-select and bulk edit, running balance, upcoming schedule rows in the list, column sorting, drag reordering of categories, accounts and dashboard cards, notes and category columns in the import preview, a rule that splits a new transaction. No month swipe; bank sync screens only seen in their no-server state; checked in headless Chromium at 390 and 768 wide, not on a real phone)
- [ ] Translations (not planned: the owner decided against a translation layer; the app is English only)
- [~] Privacy mode (hide amounts) (toggle in the Actual menu, Settings and Shift+Cmd/Ctrl+P; blurs everything marked `data-money`, which each screen has to add to its amounts)

## Budget files and sync
- [x] Budget picker: list, open, create, close (local and server files in one list with their state: this browser only, synced, on the server, out of step, missing on server)
- [x] Demo / test budget
- [x] Delete and duplicate budget (delete from this browser, from the server, or both, each with its own confirmation; server-side delete not run against a live server)
- [x] Import: YNAB4, nYNAB, Actual export (file pickers, engine importers, progress bar; verified with an Actual export, YNAB files not available to test)
- [x] Export budget (zip download, from Settings and the Actual menu)
- [~] Sync server: set URL, sign in (password, OpenID), sign out (server setup, validation, first-time password, password and OpenID redirect sign-in, sign out, change password, change or drop server; built to the engine's handlers and exercised against a mocked server only, never a live one. A real server must allow this site's origin; that failure is explained in the UI)
- [~] Remote files: download, upload, sync status and manual sync (status chip with every engine error and its recovery, sync now, sync on focus and after changes, upload, download, revert; not exercised against a live server)
- [~] End-to-end encryption: enable, enter key, reset sync (enable, change key, enter key on download or when sync needs it, reset sync with warning; not exercised against a live server)
- [ ] Backups (load / make) (not applicable: the browser engine has no backup service; Export covers it)
- [~] Multi-user: user directory, file access (directory, roles, enable/disable, remove, per-file access and ownership transfer in Settings when the server is multi-user; never run against a live OpenID server)

## Budget
- [x] Envelope budget month view with live editing (month switcher, groups, categories, click-to-edit budgeted with arithmetic, spreadsheet keys: arrows, Enter, Tab; sticky column header)
- [x] Several months side by side (focused month in full, following months compact; count chosen from the available width, with a manual override; 3 fit at 1440px, more on wider windows)
- [x] To Budget summary and breakdown, hold for next month, reset hold, move To Budget to a category, cover overbudgeting from a category
- [x] Transfer between categories, cover overspending (from To Budget or a chosen category, full or partial amount)
- [x] Rollover overspending (carryover) per category, with an indicator on the balance
- [x] Budgeted cell actions: copy last month, 3 / 6 / 12 month average, zero, repeat until the end of the year, apply template
- [x] Month actions: copy last month, zero, 3/6/12 month average; check / apply / overwrite goal templates and end of month cleanup (behind the `goalTemplatesEnabled` flag)
- [~] Budget automations editor (behind `goalTemplatesUIEnabled`): fixed, repeating, save by date, share of income, schedule, average, copy, remainder, balance cap, refill, balance goal, with a live preview. Not built: the "spend" kind (kept untouched if present), cleanup groups, by-date repeat every N months
- [x] Goal indicators on balances (from templates: met, short, how much is missing)
- [x] Category and group create, rename (inline), delete (with transfer when the engine requires it), hide / show, reorder by drag or menu, move between groups
- [x] Collapse groups (remembered), collapse / expand all, show or hide hidden categories
- [x] Income group: received amounts, add / rename / delete / reorder income categories
- [x] Notes on categories, groups and the month (popover with markdown preview and edit; the shared small markdown subset, no tables or images)
- [x] Spent amount opens that category's transactions for the month (links to `/accounts?filters=`)
- [~] Tracking budget (expenses: budgeted / spent / balance with rollover; income: budgeted / received only, as in Actual, with the income group labelling its own Received column; saved summary). Switching type lives in Settings

## Accounts and transactions
- [x] Account create (local), edit, close (with transfer), reopen, delete, reorder (add from the side panel, rename in the title, close / reopen / delete from the account menu, drag in the panel or Move up / down; no account groups)
- [x] All accounts, on budget, off budget, uncategorized views
- [~] Transaction table: virtualised, sortable, inline editing, add new (engine queries a page at a time, so an edit refetches only the pages on screen; checked with 30,000 transactions; spreadsheet keys; new-transaction row that stays open and shows what you add at once; one signed Amount column or separate Payment / Deposit columns; header sticks under the nav; no column resizing, no drag reordering of same-day transactions)
- [x] Payee and category autocomplete, create payee inline
- [x] Split transactions (split, add / remove lines, remaining indicator, distribute, fold one or all, rules that split a new transaction)
- [x] Transfers between accounts (transfer payee creates the other side, jump to it, make a transfer from two selected)
- [x] Cleared and reconciled state, reconcile flow (statement balance, difference, adjustment, lock; editing a locked transaction asks first)
- [~] Select many: bulk edit, delete, duplicate, link schedule, merge (date, account, payee, notes with replace / prepend / append / find and replace, category, amount, cleared; run rules; split lines can be selected on their own; run rules skips split parents; keyboard: Shift+Space selects a row, Cmd/Ctrl+A everything, then A / P / N / C / M / L / S / D act on the selection, Esc clears it; a long batch shows a working state, not a percentage; no "show selected only")
- [x] Search and filters, saved filters (filters from the URL as chips; the rules feature's conditions editor for every field and operator incl. one-of and between, all / any; click a chip to edit; save / apply / rename / delete)
- [x] Running balance, balance breakdown, selected total (running balance in date order when unfiltered, worked out by the engine per page, with upcoming schedules projected on top; totals count split lines, not their parent)
- [x] Notes with #tags (coloured chips; click a tag to filter)
- [x] Import: OFX, QFX, QIF, CSV, CAMT with mapping and preview (account menu or drop a file on an account; a full screen with a live preview on the engine's parsers and reconciliation: new / merge / already imported per row, change it or skip it, undo in one step; CSV delimiter, encoding, header, skip lines, column mapping, date format, separate in / out columns, in / out marker, flip, multiplier; options remembered per account in Actual's prefs. Delimiter, header row and date format are also guessed from the file. Rows without a readable date or amount are left out rather than imported as zero. Below 1320px the options sit above the preview)
- [x] Export transactions to CSV (the current view with its search and filters, from View options, or the selected transactions; the engine's export, Actual's columns)
- [~] Bank sync: GoCardless, SimpleFIN, Pluggy; link and unlink accounts (`/accounts/bank-sync`: provider status and credentials, GoCardless country / bank / consent tab, SimpleFIN and Pluggy account lists, link to an existing or a new account, sync one or all, per-account error state on the account and in the panel, unlink, per-account field mapping and options. Built to the engine's handlers and exercised against a mocked sync server only (Pluggy listing not even that); never run against a live server or a real bank. No automatic sync on an interval, no starting date / balance choice when linking, credentials are server-wide not per budget file, no Akahu or Enable Banking)
- [x] Account notes

## Payees, rules, tags
- [x] Payee list: virtualised (checked with 5,000), search, rename inline, create, delete, merge (choose which one survives), favourite, unused-only filter, per-payee category learning, rule count linking to that payee's rules, protected transfer payees
- [x] Rules list: virtualised (checked with 1,000), create, edit, delete (single and many), search, stages (pre / default / post), rules shown as condition and action chips, per-payee view (`/rules?payee=<id>`)
- [~] Rule editor at `/rules?id=<id>` (`id=new` pre-fills from `payee`, `imported_payee`, `account`, `category`): all/any, every condition field and operator, repeating dates with the full recurrence builder, set / prepend / append / delete actions, splits (fixed, percent, remainder, formula), action templates and formulas (behind their experimental flags), schedule-linked rules (conditions locked), live preview of matching transactions, apply to selected or all. Not yet: the preview lists only the first 100 matches; formulas are plain text boxes with no function help
- [x] Tags: list with usage counts linking to the transactions, colour picker, description, create, rename (rewrites notes), hide, delete (single and many), find tags in notes
- [ ] Payee locations (nearby payees): this engine version has no experimental flag for it, so it is not built

## Schedules
- [x] Schedule list with status and next date (name, payee, account, approximate / between amounts, recurrence in words, Actual's own status logic, search, show completed, "coming up" timeline; sortable columns, sticky header; no drag reorder, which Actual's desktop list does not have either)
- [x] Schedule editor: recurrence, amount, payee, account, linked rule and transactions (full recurrence builder with live date preview, auto-add toggle, per-schedule upcoming length, linked transactions with unlink, find matching and link; "Edit as rule" links to `/rules?id=`, unsaved-changes guard)
- [x] Post now, skip, complete, restart (plus post today and delete)
- [~] Upcoming transactions in account views and upcoming length setting (the setting is done, presets and custom; account views show due / missed / upcoming rows read-only, projected into the running balance; no post / skip from the row, and a schedule that transfers into an account shows only on the account it leaves)
- [x] Find schedules from history
- [x] Automatic posting and advancing (the engine service runs once a day when a budget opens, from the shell; the offline notice is raised by the files feature)

## Reports
- [x] Dashboard of widgets: add, remove, rename, drag to reorder, resize (pointer and arrow keys), reset to default, import / export JSON, several dashboard pages (create, rename, delete); no copy of a widget to another page
- [~] Net worth (date range presets and fixed months, daily / weekly / monthly / yearly interval, filters, trend and stacked-by-account charts, per-interval table, account breakdown, drill-down; the dashboard card follows the trend / by account setting)
- [x] Cash flow (income, expenses, transfers, balance line, daily or monthly by range length, filters, drill-down)
- [x] Spending analysis (month vs month, vs average of 3 / 6 / 12 months, year to date or all time, vs budget; live or fixed months; top categories)
- [~] Custom reports: builder, save, rename, delete, as dashboard cards; split by category / group / category+group (two-ring donut) / payee / account / tag / interval; payment / deposit / net / net payment / net deposit / budgeted; table, bars, stacked bars, lines, area, donut; daily to yearly intervals incl. quarterly; date range presets and fixed dates; show options, trim intervals, trend line (one line over the totals, not one per series); sort; filters through the shared conditions editor (missing: tag scope, current quarter / last 30 days presets, budgeted reports ignore non-category filters)
- [~] Summary (sum, per month, per year, per transaction, percentage), calendar, markdown (headings, nested lists, tables, quotes, code, links; images shown as text, no raw HTML) and formula widgets (QUERY, QUERY_COUNT, QUERY_EXTRACT_*, BALANCE_OF, BUDGET_QUERY for budgeted / spent / balances, spreadsheet functions; no goal dimension, no font size or colour formula)
- [~] Experimental and newer reports, gated by the same flags as Actual: budget analysis, balance forecast (engine forecast), Sankey (default income > budget > groups > categories view; no layer re-ordering, accounts or transfers), crossover point, age of money (account filters do not re-classify transfers); Monte Carlo is not built (its card is kept with a note)

## Settings
- [x] Formatting: number format, date format, first day of week, hide decimals (applied live; first day of week is stored for calendars to read)
- [~] Theme and language (theme: System, Light, Dark, Midnight, kept in this browser, also switchable from the command bar; language is English only by decision)
- [x] Budget type switch (with warning; the budget screen decides what a tracking budget looks like)
- [~] Encryption, export, reset sync, repair tools (reset cache, fix splits) (export, reset cache and fix splits verified; encryption and reset sync need a live server)
- [x] Experimental features (Actual's flags as synced prefs; `useFeatureFlag` for other screens)
- [~] Authentication settings (signed-in user, server, sign out, change password, switch between password and OpenID; mocked server only)
- [~] Currency settings (behind the experimental flag, like Actual: currency, symbol side, spacing, shown on every amount; always two decimals)

## Known issues

Found in an end-to-end pass on fresh budgets (set-up, month-end, automation, reports, import / export, undo, privacy mode, keyboard only) and not fixed.

- The first load is still 5.7 MB of JavaScript (1.6 MB gzipped). About 4.8 MB of that is Actual's engine, which `@actual-app/api` ships as one inlined worker; splitting it needs changes to `src/engine.ts` or the Vite config. Screens are separate chunks now. Opening Accounts or Schedules also fetches a 0.97 MB chunk, because Actual's shared schedule logic imports its rule engine (formulas, templates).
- The import parsers (two small modules) still load at start-up through the accounts panel's drop target; only the import screen itself is lazy.
- A long bulk edit shows "Working on N transactions" in the selection bar, not a percentage: the engine does the batch in one call.
- On the Payees screen the "Unused" badges and count refresh when the screen opens and after create and merge there. A change made elsewhere while it stays open (undo, another device) shows after reopening it.
- Sticky table headers now use only `position: sticky` and `clip-path`, but were checked in Chromium only. Not run in Safari or Firefox.
- Split parents in the transaction table read as "Payee: empty" and "transaction cleared" to screen readers, although the row shows the payee.
- Settings rows are `<label>`s: a button in a row is announced with the row's title and description before its own text, and clicking the row's text presses the button.
- A transaction posted from a schedule carries no schedule marker in the account table.
- The Tags screen lists nothing until "Find tags in notes" is pressed (as in Actual), although its intro says a #word becomes a tag.
- The empty Schedules screen leads with "Find schedules in my history"; on a new budget "Add schedule" is the useful action.
- Undoing back to a fully assigned month replays the "Every cent has a job" toast.
- In privacy mode chart axis ticks (compact values such as 2k) stay readable.
- The import preview's Notes column is narrow while space is left over on the right.
- Not exercised in this pass: the production build in a browser (dev server only), the dark theme, phone layouts, a live sync server or bank, YNAB / QIF / CAMT files, very large budgets.
