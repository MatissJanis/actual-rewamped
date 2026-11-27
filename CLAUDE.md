# Actual, reimagined

A browser-only React app with feature parity with Actual Budget, on a new design. It runs the real Actual engine in the browser through `@actual-app/api`; there is no backend of our own.

Owner's design brief: "a super modern app for the 21st century. Built by Apple. With popping colors, animations and a bit of fun."

## Design

- The approved look is what the Budget and Accounts screens show today: flat near-white tinted canvas, opaque floating panes, floating pill nav, huge heavy titles, slim colour meters, gradient account cards, one accent colour per section, springy motion, View Transitions between screens.
- Tokens live in `src/styles/tokens.css`. Use them; never hard-code colours, radii, shadows, easings or font sizes that a token covers. Colours are OKLCH. No `#000`/`#fff`.
- No backdrop-filter glass. No gradient text. No side-stripe borders. No em dashes in UI copy.
- Animate only `transform`, `opacity`, `filter`, colours. Respect `prefers-reduced-motion`.
- Never put a transition on an inherited custom property such as `--accent`: every element inherits it, so the whole page is re-styled each frame. The section colour glides through `--canvas-accent` (not inherited, `base.css`); a theme switch is one cross-fade of the page (`setTheme`).
- Numbers use tabular figures. Every interactive element has a visible keyboard focus style and an accessible name.
- Modals are a last resort: prefer inline editing, popovers and in-place expansion.

## Code

- **Engine access:** only through `src/engine.ts`. `send(name, args)` calls any Actual engine handler (types: `Handlers` in `@actual-app/core/types/handlers`; implementations to read: `node_modules/@actual-app/core/src/server/**/app.ts`). `listen(event, fn)` subscribes to engine events.
- **Reading data:** TanStack Query, `useQuery({ queryKey: [...], queryFn: () => send(...) })`. Shared hooks live in `src/data/`.
- **Writing data:** use `mutate` from `src/data/` (it calls `send`, then invalidates every query). Engine `sync-event`s also invalidate everything. Do not hand-maintain caches.
- **Reuse Actual's logic, do not reimplement it:** `@actual-app/core/shared/*` (months, util for currency and number formatting, query `q`, rules, schedules, transactions/splits, transfer) and `@actual-app/core/types/*`. When unsure how a feature behaves, the reference implementation is the official client at https://github.com/actualbudget/actual (`packages/desktop-client`).
- **Amounts** are integer cents everywhere. Format with the helpers in `src/format.ts`.
- **UI primitives** are in `src/ui/` (built on `react-aria-components`). Use them before writing a new control; add a new primitive there when several features need it.
- **Features** live in `src/features/<name>/`, one folder per screen area, routed from `src/routes.tsx`. Styles are CSS Modules next to the component (`Thing.module.css`).
- TypeScript strict, no `any`. `npm run build` (type-check + bundle) and `npm run lint` must pass.
- Do not add a dependency for something a few lines, the platform, or an installed package already does.
- `PARITY.md` tracks what is built against Actual's feature set. Update it when a feature lands; mark things honestly (done / partial / missing).

## Running

- `npm run dev` serves the app; it needs the cross-origin isolation headers already set in `vite.config.ts`.
- With no budget open the app shows the budget picker; "Try the demo budget" creates realistic sample data.
- Performance check: `scripts/perf.mjs` times start-up, every navigation, the common interactions and scrolling on the open budget (unthrottled and at 4x CPU throttle), and prints a table. Rows marked `over` miss the goals at its top; it fails when a row is more than half again over its goal. Run it against a production build, from the repo root (it takes about four minutes):
  `npm run build && npx vite preview --port 5198 --strictPort`, then `playwright-cli open http://localhost:5198/ --persistent && playwright-cli run-code --filename=scripts/perf.mjs`.

## Shared kit and conventions

Import data from `src/data`, UI from `src/ui`, formatting from `src/format`. Do not edit the kit for one screen's needs; add a prop or a new primitive when several features need it.

### Reading and writing

```ts
// read: one useQuery over one engine call. Nobody invalidates by key; any change refetches everything.
export const useThings = () => useQuery({ queryKey: ['things'], queryFn: () => send('things-get') })
// write: resolves once screen data is fresh; on failure shows an error toast and rethrows.
await mutate('budget/budget-amount', { month, category, amount })
```

Queries never go stale on a timer (`staleTime: Infinity`, no retry). `src/data/client.ts` is the only engine listener.

### `src/data`

- `mutate(name, args)`: same signature as `send`. `invalidateAll()`, `queryClient`.
- `useBudgetFile()`: open budget's metadata (`id`, `budgetName`) or `null`. `useBudgets()`: local files. `openBudget(id)`, `createBudget(name?)`, `createDemoBudget()`, `closeBudget()`.
- `useAccounts()`: `Account[]` = `AccountEntity & { balance, color }` (`color` is card palette 1-8), all accounts in sidebar order.
- `useCategories()`: `{ grouped, list }`. `usePayees()`. `usePrefs()`: synced prefs.
- `useBudgetMonth(month)`: totals, groups and categories for `'YYYY-MM'` (`spent` is negative). `useBudgetMonths()`: months that exist.
- `useFeatureFlag(name)`: whether one of Actual's experimental features is on (toggled in Settings, stored as the synced pref `flags.<name>`).
- `usePrivacy()`: `[on, toggle]` for privacy mode. While on, `<html data-privacy>` is set and base.css blurs every element that carries the bare attribute `data-money` (hover reveals). **Put `data-money=""` on anything that shows an amount**; `AnimatedNumber` and `AmountInput` already do.
- `undo()`, `redo()`: the engine's undo history with a toast. Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z are wired once in the shell and skipped while a text input has focus; do not add your own handler.
- Files and sync (owned by `features/files`): `useServer()` (`url`, `status` none | unreachable | setup | signed-out | signed-in, `user`, `multiuser`), `useSyncState()`, `syncNow()`, `useAllFiles()`, `exportBudget(name)`, `switched()` (call after any engine call that opens or closes a budget). The browser engine opens files with syncing paused; `startSync` in `src/data/sync.ts` turns it on for files that live on the server.

### `src/format`

`money(cents, { sign? })`, `parseMoney(text, current?)` (arithmetic; leading `+ * /` is relative), `date(day)`, `parseDate(text)`, `dateShort`, `monthName`, `monthShort`, `monthYear`, and `months` (Actual's month helpers).

### `src/ui`

- `Button`: `variant` accent | ghost (default) | quiet | danger | onColor, `size` sm | md, `iconOnly` (needs `aria-label`), `onPress`, `isPending`, `isDisabled`.
- `Pane`: `main` (one per screen, morphs between screens), `padded`. `PageHeader`: `kicker` or `toolbar`, `title`, `mega`, `titleTransition`, `children` (under the title), `hero`. `Kicker`. `Stats`: `items: { label, value, main?, negative? }[]`.
- `TextField`: `label`, `description`, `errorMessage`, `placeholder`, `value`, `onChange`. `SearchField`: `aria-label`, `value`, `onChange`.
- `AmountInput`: `value` (cents), `onCommit(cents)` (return the mutate promise), `aria-label`. Enter or Tab commits, Esc cancels.
- `Select`: `items: { id, label }[]`, `value`, `onChange`, `label` or `aria-label`.
- `Combobox`: `items` or `groups: { title, items }[]` (item: `{ id, label, hint?, dim? }`), `value` (id or null), `onChange`, `onCreate?(text)` (adds a `Create "text"` row; return the new id), `clearable`, `variant` field | cell (cell = chromeless, for table rows), `label` or `aria-label`, `placeholder`.
- `CategoryPicker`: `value`, `onChange`, `month?` (shows balances), `showHidden?`, `allowSplit?` (value `'split'`), `expenseOnly?`. `PayeePicker`: `noTransfers?`, `allowCreate?` (default on, creates through the engine). `AccountPicker`: `showClosed?`, `only?` on-budget | off-budget. All take the Combobox layout props (`variant`, `clearable`, `label`, ...). Values are ids.
- `DateInput`: `value` (`'YYYY-MM-DD'` or null), `onChange`, `variant` field | cell, `label` or `aria-label`. Typed in the budget's date format, or picked from the calendar. `MonthPicker`: `value` (`'YYYY-MM'`), `onChange`, `min?`, `max?`.
- `Table` (`columns`: CSS grid template, `aria-label`), `TableHeader`, `ColumnHeader` (`numeric`, `sort` asc | desc | null, `onSort`), `TableRow` (`selected`, `group`, `onClick`), `TableCell` (`numeric`, `muted`, `strong`). Plain grid rows: wrap them in your own virtualiser. The header sticks to the nearest scroller.
- `MenuTrigger`, `Menu` (`placement`), `MenuItem` (`icon`, `danger`, `hint`, `onAction` or `href`), `MenuSeparator`, `MenuGroup` (`title`).
- `PopoverTrigger`, `Popover` (`aria-label`; children or `(close) => node`). `DialogTrigger`, `Dialog` (`title`, `width`, `isOpen`, `onOpenChange`), `DialogActions`.
- `confirm({ title, body, confirmLabel, danger })`: promise of a boolean. `toast(message, { tone?: 'error' })`.
- `notify({ id?, title, message?, tone?: 'info' | 'warning' | 'error', action?: { label, run }, secondary? })`: a persistent notice (top right) that stays until dismissed or its action succeeds; same `id` replaces. `dismissNotice(id)`. Use it when a toast would vanish before it can be read or acted on.
- `FormSection` (`title`), `FormRow` (`label`, `description`, control as children) inside `<Pane padded>`.
- `Switch`, `Checkbox` (children is the label). `Tooltip` (`label`). `Meter` (`value` 0-1, `over`, `marker`, `color`). `EmptyState` (`icon`, `title`, children, `action`). `Skeleton`. `AnimatedNumber` (`value`, `format`). `Card` (`palette` 1-8, `hero`, `backdrop`, `overlay`), `CardRow`. `Icon` (`name`, `size`; add paths in `Icon.tsx`), `Logo`.
- Narrow layouts: two breakpoints, in CSS: `max-width: 1000px` (accounts panel becomes a drawer) and `max-width: 700px` (phone: bottom tab bar, `--bar-h` is the top safe area, `--nav-space` is what the tab bar covers, Menu / Popover / Select / Dialog turn into bottom sheets by themselves). `usePhone()` is for the few places a phone gets a different component; hover-revealed controls need a `@media (hover: none)` fallback.
- Helpers: `cx`, `Link`, `useGo()`, `useAccent(color)`, `cardVars(n)`, `cardAccent(n)`, `groupColor(i)`, `useBump(value)`, `morph(fn)`, `confetti(el)`, `reducedMotion()`, `token(name)`.

### What a feature must do

- **Routes:** `features/<name>/index.tsx` exports only `routes: RouteObject[]`, with `handle: section('<id>')` (from `src/app/sections.ts`) on its top route. `src/routes.tsx` already includes every feature; do not edit it.
- **Accent:** the shell sets the section accent from that handle. A screen about one coloured thing can override it while mounted: `useAccent(cardAccent(account.color))`.
- **Screens** are a `PageHeader` on the canvas plus panes, exactly one of them `<Pane main>`.
- **Navigation** always goes through `<Link>`, `useGo()` or `MenuItem href`, never a bare `navigate`, so screens morph. `go(to, 'next' | 'prev')` with `titleTransition="month"` slides sideways.
- **Nav:** Budget, Accounts, Reports, Schedules sit in the pill; Payees, Rules, Tags, Settings are under More. New top-level areas go in `sections.ts` and `tokens.css` (`--accent-<id>`).
- **React Aria in React 19 dev builds:** do not re-render `ListBoxSection` or `MenuSection` children while their list is open (filtering, live data); it crashes React's dev profiler. Use flat rows with heading items, as `Combobox` does.

## Working alongside other agents

Several agents work in this tree at the same time, each owning one `src/features/<name>/` folder.

- Edit freely inside your own feature folder. Outside it, only make additive changes: a new file in `src/ui/` or `src/data/`, a new export line in a barrel, a new icon path, a new token. Never restructure, rename or restyle shared code another feature relies on; if shared code has a bug, fix it minimally and say so in your report.
- `PARITY.md`: edit only the lines for your own area.
- If `npm run build` fails because of a file outside your folder, another agent is mid-change: do not fix their code, re-run later, and judge only errors in files you own. Both `npm run build` and `npm run lint` must be clean for your files when you finish.
- No git commits, no new dev servers (one is running at http://localhost:5199/ with HMR), no edits to `vite.config.ts` or `src/engine.ts`.
- Cross-feature contracts:
  - To show a set of transactions from another feature, link to `/accounts?filters=<encodeURIComponent(JSON.stringify(conditions))>` where `conditions` is Actual's rule-condition array (`{ field, op, value }[]`). The accounts feature owns that route and the transaction table.
  - To open a rule in the rule editor from another feature, link to `/rules?id=<ruleId>`. The rules feature owns the rule editor and the conditions/actions editor (`src/features/rules/`).
  - To open a schedule, link to `/schedules?id=<scheduleId>`.

## Checking your work in a browser (required)

Unseen UI is not done. Use the `playwright-cli` skill against http://localhost:5199/. Headless Chromium cannot launch inside the command sandbox, so that command has to run with the sandbox disabled; that is expected for this purpose only. Do not use tooling from other project directories on this machine, and do not use the Chrome extension tools. A fresh browser profile has no budget: click "Try the demo budget" and wait a few seconds. Screenshot at 1440px and 1100px wide, look at the screenshots, compare against the Budget screen for consistency, exercise every interaction you built, and check the console for errors. Save screenshots under the session scratchpad in a folder named after your feature. In your final report, list what you verified in the browser and what you did not.
