# Actual, reimagined

> [!WARNING]
> **This is an exploration, not a product.** It was built with [Claude](https://claude.com/claude-code) as an experiment in what a redesigned Actual could look like. There is no intention to make it production ready, maintain it, or support it. Do not rely on it for your real budget; use the official [Actual Budget](https://actualbudget.org) app.

An alternative web client for [Actual Budget](https://actualbudget.org) with a new design. It runs the real Actual engine in your browser through [`@actual-app/api`](https://www.npmjs.com/package/@actual-app/api), so there is no backend of its own: your budget lives in the browser, and can optionally sync with an Actual sync server.

**[Try it live: actual-rewamped.netlify.app](https://actual-rewamped.netlify.app)** (pick "Try the demo budget" to look around with sample data)

[![The Budget screen with the demo budget](docs/screenshot.png)](https://actual-rewamped.netlify.app)

## What it does

The goal is feature parity with the official Actual client:

- **Budget:** envelope and tracking budgets, several months side by side, goals and templates, notes, carryover.
- **Accounts and transactions:** inline editing, splits, transfers, reconciliation, filters, search, bulk edits.
- **Reports:** dashboard with net worth, cash flow, spending and custom reports.
- **Schedules, payees, rules, tags.**
- **Import and export:** OFX, QFX, QIF, CSV and CAMT files, YNAB and Actual budget files.
- **Files and sync:** local budgets, sync server sign-in, end-to-end encryption, bank sync.
- **Also:** command bar (Cmd/Ctrl+K), undo and redo, privacy mode, light, dark and midnight themes, phone layouts.

[`PARITY.md`](PARITY.md) tracks each feature as done, partial or missing.

## Status

This is an experiment and will stay one; see the warning at the top.

- Everything that talks to a sync server (sign-in, sync, encryption, multi-user, bank sync) has only been tested against mocks, never a real server.
- Tested mainly in Chrome. Safari has had light testing; Firefox and real phones have had none.
- English only.

Keep a backup of any budget you care about before opening it here.

## Running it

Requires Node.js 22 or newer.

```sh
npm install
npm run dev
```

Open the address Vite prints. With no budget open, the app shows the budget picker; **Try the demo budget** creates sample data.

Other commands:

| Command | What it does |
|---|---|
| `npm run build` | Type-check and build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm run lint` | Lint with oxlint |

### Hosting

The build is a static site, but the engine needs cross-origin isolation. Whatever serves `dist/` must send these headers:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

A sync server must also allow requests from the address this app is served at, which the official app never needs because the server serves it.

## How it is built

- React 19, TypeScript, Vite.
- The Actual engine runs in a web worker and stores data in IndexedDB. All access goes through `src/engine.ts`.
- TanStack Query for reads; every write refetches what is on screen, and engine events (sync, undo) do the same.
- UI primitives in `src/ui` on top of React Aria Components, styled with CSS Modules and design tokens in `src/styles/tokens.css`.
- One folder per screen area in `src/features`.

[`CLAUDE.md`](CLAUDE.md) has the conventions in detail. `scripts/perf.mjs` is a repeatable performance check.

## Credits

All budgeting logic comes from [Actual Budget](https://github.com/actualbudget/actual). This project only replaces the interface.
