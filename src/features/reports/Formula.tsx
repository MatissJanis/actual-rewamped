import { useState } from 'react'
import { CustomFunctionsPlugin, createBudgetQueryPrefetchKey, customFunctionsTranslations, setCachedUserPreferences } from '@actual-app/core/shared/formulas/customFunctions'
import type { BudgetQueryRequest, FormulaQueryContext } from '@actual-app/core/shared/formulas/customFunctions'
import { q } from '@actual-app/core/shared/query'
import type { FormulaWidget } from '@actual-app/core/types/models'
import { HyperFormula } from 'hyperformula'
import { send } from '../../engine'
import { months } from '../../format'
import { Button, Icon, Pane, Skeleton, TextField } from '../../ui'
import { between, budgetGroups, carried, resolveRange, run, sum, useEarliest, useReport, useWidgetMeta, where } from './data'
import { Drench, Filters, Missing, RangeControl, ReportHeader } from './parts'
import styles from './parts.module.css'

type Meta = Partial<NonNullable<FormulaWidget['meta']>>
type Queries = NonNullable<Meta['queries']>

// The functions Actual adds to the spreadsheet language (QUERY, BALANCE_OF, BUDGET_QUERY, ...), from the engine's shared code.
try {
  HyperFormula.registerFunctionPlugin(CustomFunctionsPlugin, customFunctionsTranslations)
} catch {
  // already registered (hot reload)
}

function calculate(formula: string, context: FormulaQueryContext): unknown {
  const sheet = HyperFormula.buildEmpty({ licenseKey: 'gpl-v3', language: 'enUS', dateFormats: ['DD/MM/YYYY', 'YYYY-MM-DD', 'YYYY/MM/DD'], context: { formulaQuery: context } })
  try {
    const id = sheet.getSheetId(sheet.addSheet('Sheet1'))!
    sheet.setCellContents({ sheet: id, col: 0, row: 0 }, [[formula]])
    return sheet.getCellValue({ sheet: id, col: 0, row: 0 })
  } finally {
    sheet.destroy()
  }
}

const budgetCats = async (month: string) => (await budgetGroups(month)).flatMap((g) => g.categories ?? [])

/** BUDGET_QUERY: a budget figure summed over categories and months, in currency units. Ported from Actual's formula card. */
async function budgetValue(dimension: string, ids: string[], start: string, end: string) {
  const dim = dimension.toLowerCase()
  if (!['budgeted', 'spent', 'balance_start', 'balance_end'].includes(dim)) throw new Error(`BUDGET_QUERY cannot read "${dimension}" here`)
  const wanted = new Set(ids)
  const sheets = await Promise.all(months.rangeInclusive(start, end).map(async (m) => (await budgetCats(m)).filter((c) => wanted.has(c.id))))
  if (dim === 'budgeted' || dim === 'spent') return sum(sheets.flat().map((c) => c[dim] ?? 0)) / 100
  // balances chain month to month: what is left over (or overspent with rollover on) carries
  let running = carried((await budgetCats(months.prevMonth(start))).filter((c) => wanted.has(c.id)))
  let first = running
  let last = running
  sheets.forEach((cats, i) => {
    if (i === 0) first = running
    last = sum(cats.map((c) => (c.budgeted ?? 0) + (c.spent ?? 0))) + running
    running = carried(cats)
  })
  return (dim === 'balance_start' ? first : last) / 100
}

/**
 * Evaluate a formula card the way Actual does: run it once so the functions report which queries, accounts
 * and budget figures they need, fetch those, then run it again with the numbers in place.
 */
async function evaluate({ formula, queries, earliest }: { formula: string; queries: Queries; earliest?: string }): Promise<string> {
  if (!formula.trim().startsWith('=')) return 'A formula starts with ='
  setCachedUserPreferences(await send('formula-load-user-preferences', { browserLocale: navigator.language }))
  const ctx = {
    queryNames: new Set<string>(), queryCountNames: new Set<string>(), queryExtractCategoryNames: new Set<string>(), queryExtractTimeframeStartNames: new Set<string>(), queryExtractTimeframeEndNames: new Set<string>(),
    balanceOfNames: new Set<string>(), budgetQueryRequests: new Map<string, BudgetQueryRequest>(),
    querySumPrefetch: new Map<string, number>(), queryCountPrefetch: new Map<string, number>(), queryExtractCategoriesPrefetch: new Map<string, string[]>(),
    queryExtractTimeframeStartPrefetch: new Map<string, string>(), queryExtractTimeframeEndPrefetch: new Map<string, string>(),
    balanceOfPrefetch: new Map<string, number>(), budgetQueryPrefetch: new Map<string, number>(), budgetQueryErrors: new Map<string, string>(),
  } satisfies FormulaQueryContext
  calculate(formula, ctx)

  const range = (name: string) => {
    const tf = queries[name]?.timeFrame
    if (!tf?.mode) return null
    const [s, e] = resolveRange(tf.mode === 'sliding-window' ? { ...tf, start: months.getMonth(tf.start), end: months.getMonth(tf.end) } : tf, earliest)
    return [months.getMonth(s), months.getMonth(e)] as const
  }
  const transactions = async (name: string) => {
    const r = range(name)
    const base = q('transactions').filter(await where(queries[name]))
    return r ? base.filter(between(months.firstDayOfMonth(r[0]), months.lastDayOfMonth(r[1]))) : base
  }
  const unknown = [...ctx.queryNames, ...ctx.queryCountNames, ...ctx.queryExtractCategoryNames].find((n) => !queries[n])
  if (unknown !== undefined) return `No query named "${unknown}"`
  for (const n of ctx.queryNames) ctx.querySumPrefetch.set(n, ((await run<number | null>((await transactions(n)).calculate({ $sum: '$amount' }))) ?? 0) / 100)
  for (const n of ctx.queryCountNames) ctx.queryCountPrefetch.set(n, (await run<number | null>((await transactions(n)).calculate({ $count: '*' }))) ?? 0)
  for (const n of ctx.queryExtractTimeframeStartNames) ctx.queryExtractTimeframeStartPrefetch.set(n, range(n)?.[0] ?? months.currentMonth())
  for (const n of ctx.queryExtractTimeframeEndNames) ctx.queryExtractTimeframeEndPrefetch.set(n, range(n)?.[1] ?? months.currentMonth())
  if (ctx.queryExtractCategoryNames.size) {
    const categories = await send('get-categories')
    for (const n of ctx.queryExtractCategoryNames) {
      // only the category parts of a query pick budget categories; with none, every visible expense category
      const picks = (queries[n].conditions ?? []).filter((c) => c.field === 'category' || c.field === 'category_group')
      const matches = (c: (typeof categories.list)[number]) =>
        picks.every((p) => {
          const hit = ([] as unknown[]).concat(p.value).includes(p.field === 'category' ? c.id : c.group)
          return p.op === 'isNot' || p.op === 'notOneOf' ? !hit : hit
        })
      ctx.queryExtractCategoriesPrefetch.set(n, categories.list.filter((c) => !c.is_income && (picks.length ? matches(c) : !c.hidden)).map((c) => c.id))
    }
  }
  if (ctx.balanceOfNames.size) {
    const accounts = await send('accounts-get')
    for (const literal of ctx.balanceOfNames) {
      const account = accounts.find((a) => a.id === literal) ?? accounts.find((a) => a.name === literal)
      ctx.balanceOfPrefetch.set(literal, account ? ((await run<number | null>(q('transactions').filter({ account: account.id }).calculate({ $sum: '$amount' }))) ?? 0) / 100 : 0)
    }
  }
  ctx.budgetQueryRequests.clear()
  calculate(formula, ctx)
  for (const request of ctx.budgetQueryRequests.values()) {
    const key = createBudgetQueryPrefetchKey(request)
    try {
      ctx.budgetQueryPrefetch.set(key, await budgetValue(request.dimension, request.categoryIds, request.startMonth, request.endMonth))
    } catch (err) {
      ctx.budgetQueryErrors.set(key, err instanceof Error ? err.message : String(err))
    }
  }
  const value = calculate(formula, ctx)
  if (typeof value === 'number') return value.toLocaleString(undefined, { maximumFractionDigits: 2 }).replace('-', '−')
  if (value && typeof value === 'object') return `Cannot work that out (${(value as { message?: string; type?: string }).message || (value as { type?: string }).type})`
  return value == null ? '' : String(value)
}

function useFormula(meta: Meta) {
  const { data: earliest } = useEarliest()
  return useReport('formula', { formula: meta.formula ?? '', queries: meta.queries ?? {}, earliest }, evaluate)
}

export function FormulaCard({ widget }: { widget: FormulaWidget }) {
  const { data } = useFormula(widget.meta ?? {})
  return data === undefined ? <Skeleton /> : <div className={styles.summary}><span data-money="" className={styles.fit}>{data}</span></div>
}

export function FormulaScreen() {
  const { meta, update, state } = useWidgetMeta<FormulaWidget>('formula-card')
  const { data } = useFormula(meta)
  const [draft, setDraft] = useState<string | null>(null)
  if (state === 'missing') return <Missing />
  const queries = meta.queries ?? {}
  const setQuery = (name: string, patch: Queries[string] | null, rename?: string) =>
    update({ queries: Object.fromEntries(Object.entries(queries).flatMap(([k, v]) => (k !== name ? [[k, v]] : patch ? [[rename || k, { ...v, ...patch }]] : []))) })
  const commit = () => {
    if (draft != null && draft !== meta.formula) update({ formula: draft })
    setDraft(null)
  }
  return (
    <>
      <ReportHeader title={meta.name || 'Formula'} onRename={(name) => update({ name })} />
      <Drench hero className={styles.summaryHero}>
        <span className={styles.drenchLabel}>Result</span>
        {data === undefined ? <Skeleton /> : <span data-money="" className={styles.figureXl}>{data || ' '}</span>}
      </Drench>
      <Pane main padded>
        <h2 className={styles.h2}>Formula</h2>
        <TextField
          aria-label="Formula"
          className={styles.formula}
          value={draft ?? meta.formula ?? ''}
          onChange={setDraft}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          description={'QUERY("name") is the sum of a query below and QUERY_COUNT("name") how many transactions it has. BALANCE_OF("account") is an account balance; BUDGET_QUERY("budgeted", QUERY_EXTRACT_CATEGORIES("name"), "2026-01", "2026-12") reads the budget. Spreadsheet functions such as ROUND, IF and SUM work.'}
        />
        <h2 className={styles.h2} style={{ marginTop: 'var(--s-8)' }}>Queries</h2>
        {Object.entries(queries).map(([name, query]) => (
          <div key={name} className={styles.controls}>
            <TextField aria-label="Query name" className={styles.queryName} defaultValue={name} onBlur={(e) => { const next = e.target.value.trim(); if (next && next !== name && !(next in queries)) setQuery(name, {}, next) }} />
            <RangeControl value={query.timeFrame} onChange={(timeFrame) => setQuery(name, { timeFrame })} />
            <Filters conditions={query.conditions} conditionsOp={query.conditionsOp} onChange={(f) => setQuery(name, f)} />
            <span className={styles.spacer} />
            <Button variant="quiet" iconOnly aria-label={`Remove query ${name}`} onPress={() => setQuery(name, null)}><Icon name="trash" size={16} /></Button>
          </div>
        ))}
        <div className={styles.controls}>
          <Button onPress={() => update({ queries: { ...queries, [`query${Object.keys(queries).length + 1}`]: { conditions: [], conditionsOp: 'and' } } })}><Icon name="plus" size={16} />Add a query</Button>
        </div>
      </Pane>
    </>
  )
}
