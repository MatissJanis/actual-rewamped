import type { RuleEntity } from '@actual-app/core/types/models'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { mutate, usePayees } from '../../data'
import { Button, Checkbox, ColumnHeader, EmptyState, Icon, Link, PageHeader, Pane, SearchField, Skeleton, Table, TableCell, TableHeader, TableRow, Tooltip, confirm, cx, toast, useGo } from '../../ui'
import { useNames, useRules } from './data'
import { STAGES, describeAction, describeCondition, partText } from './meta'
import type { Part } from './meta'
import { RuleEditor } from './RuleEditor'
import { Chips } from './RuleSentence'
import sticky from './list.module.css'
import styles from './RulesScreen.module.css'
import { StatCard } from './StatCard'

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const mentions = (rule: RuleEntity, payee: string) =>
  [...rule.conditions, ...rule.actions].some((x) => 'field' in x && x.field === 'payee' && (x.value === payee || (Array.isArray(x.value) && (x.value as string[]).includes(payee))))
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** `/rules` is the list; `/rules?id=<ruleId>` (or `id=new`) is the editor; `/rules?payee=<payeeId>` lists one payee's rules. */
export function RulesScreen() {
  const [params] = useSearchParams()
  const id = params.get('id')
  return id ? <RuleEditor key={id} id={id} /> : <RulesList />
}

type Described = { rule: RuleEntity; conditions: Part[]; actions: Part[]; text: string }

/** One rule as a sentence. Memoised so scrolling and selecting only render the rows that changed. */
const RuleRow = memo(function RuleRow({ item, selected, onToggle, onRemove }: { item: Described; selected: boolean; onToggle: (id: string) => void; onRemove: (ids: string[]) => Promise<void> }) {
  const go = useGo()
  const { rule } = item
  return (
    <TableRow selected={selected} className={styles.rule} onClick={() => go(`/rules?id=${rule.id}`)}>
      <TableCell onClick={(e) => e.stopPropagation()}><Checkbox aria-label="Select rule" isSelected={selected} onChange={() => onToggle(rule.id)} /></TableCell>
      <TableCell className={styles.wrap}><Chips parts={item.conditions} joiner={rule.conditionsOp === 'or' ? 'or' : 'and'} /></TableCell>
      <TableCell className={styles.arrow}><Icon name="right" size={16} /></TableCell>
      <TableCell className={styles.wrap}><Chips parts={item.actions} /></TableCell>
      <TableCell className={styles.tools} onClick={(e) => e.stopPropagation()}>
        <Link to={`/rules?id=${rule.id}`} aria-label="Edit rule" className={styles.tool}><Icon name="edit" size={16} /></Link>
        <button type="button" aria-label="Delete rule" className={styles.tool} onClick={() => void onRemove([rule.id]).catch(() => {})}><Icon name="trash" size={16} /></button>
      </TableCell>
    </TableRow>
  )
})

function RulesList() {
  const [params] = useSearchParams()
  const payeeId = params.get('payee')
  const { data: rules } = useRules()
  const { data: payees } = usePayees()
  const names = useNames()
  const go = useGo()
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const payee = payees?.find((p) => p.id === payeeId)
  const newHref = payeeId ? `/rules?id=new&payee=${payeeId}` : '/rules?id=new'

  const described = useMemo(
    () =>
      (rules ?? []).map((rule) => {
        const conditions = rule.conditions.map((c) => describeCondition(c, names))
        const actions = rule.actions.map((a) => describeAction(a, names))
        return { rule, conditions, actions, text: norm([...conditions, ...actions].map(partText).join(' ')) }
      }),
    [rules, names],
  )
  const needle = norm(search.trim())
  const shown = useMemo(() => described.filter((d) => (!payeeId || mentions(d.rule, payeeId)) && (!needle || d.text.includes(needle))), [described, payeeId, needle])
  const shownIds = shown.map((d) => d.rule.id)
  const picked = shownIds.filter((x) => selected.has(x))
  const toggle = useCallback((ruleId: string) => setSelected((s) => new Set(s.has(ruleId) ? [...s].filter((x) => x !== ruleId) : [...s, ruleId])), [])

  // one flat list for the virtualiser: a heading for each stage that has rules, then its rules
  const items = useMemo(
    () =>
      STAGES.flatMap((stage) => {
        const inStage = shown.filter((d) => (d.rule.stage ?? 'default') === stage.id)
        return inStage.length ? [{ stage, count: inStage.length }, ...inStage] : []
      }),
    [shown],
  )
  const list = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const hasRows = shown.length > 0
  useLayoutEffect(() => {
    if (list.current) setTop(list.current.getBoundingClientRect().top + window.scrollY)
  }, [hasRows])
  // oxlint-disable-next-line react/incompatible-library -- the virtualiser's functions are read during this render only
  const rows = useWindowVirtualizer({
    count: items.length,
    estimateSize: (i) => ('stage' in items[i] ? 66 : 50),
    getItemKey: (i) => { const item = items[i]; return 'stage' in item ? item.stage.id : item.rule.id },
    overscan: 8,
    scrollMargin: top,
  })

  const remove = useCallback(async (ids: string[]) => {
    const ok = await confirm({ title: ids.length === 1 ? 'Delete this rule?' : `Delete ${ids.length} rules?`, body: 'Transactions it already changed stay as they are.', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    const { someDeletionsFailed } = await mutate('rule-delete-all', ids)
    setSelected(new Set())
    toast(someDeletionsFailed ? 'Some rules belong to a schedule and were kept. Delete the schedule instead.' : ids.length === 1 ? 'Rule deleted' : `${ids.length} rules deleted`, someDeletionsFailed ? { tone: 'error' } : undefined)
  }, [])

  return (
    <>
      <PageHeader
        kicker="Automation"
        title="Rules"
        hero={<StatCard palette={2} label="Rules" value={rules?.length ?? 0} foot="Run on every new transaction" action={<Button variant="onColor" onPress={() => go(newHref)}><Icon name="plus" size={16} />New rule</Button>} />}
      >
        Rules rename payees, set categories and tidy notes for you as transactions come in. They run in three stages, top to bottom.
      </PageHeader>
      <Pane main>
        <div className={styles.toolbar}>
          <SearchField aria-label="Search rules" placeholder="Search rules" value={search} onChange={setSearch} />
          {payeeId && (
            <span className={styles.scope}>
              Rules for <b>{payee?.name ?? 'this payee'}</b>
              <Tooltip label="Show all rules"><Button variant="quiet" size="sm" iconOnly aria-label="Show all rules" onPress={() => go('/rules')}><Icon name="close" size={14} /></Button></Tooltip>
            </span>
          )}
          <span className={styles.spacer} />
          {picked.length > 0 && <Button variant="danger" onPress={() => void remove(picked).catch(() => {})}><Icon name="trash" size={16} />Delete {plural(picked.length, 'rule')}</Button>}
        </div>
        {!rules ? (
          <div className={styles.loading}>{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} height={34} />)}</div>
        ) : !shown.length ? (
          <EmptyState icon="rules" title={rules.length ? 'No rules match' : 'No rules yet'} action={<Button variant="accent" onPress={() => go(newHref)}>New rule</Button>}>
            {payeeId ? `Nothing is automated for ${payee?.name ?? 'this payee'} yet. A rule can set its category every time.` : rules.length ? 'Try fewer words, or search for a payee, category or amount.' : 'A rule says: when a transaction looks like this, change it like that. Start with a payee you always categorise the same way.'}
          </EmptyState>
        ) : (
          <Table aria-label="Rules" columns="24px minmax(0, 1.15fr) 20px minmax(0, 1fr) 76px" className={cx(styles.table, sticky.sticky)}>
            <TableHeader>
              <ColumnHeader><Checkbox aria-label="Select all rules" isSelected={picked.length === shown.length} isIndeterminate={picked.length > 0 && picked.length < shown.length} onChange={(all) => setSelected(new Set(all ? shownIds : []))} /></ColumnHeader>
              <ColumnHeader>When</ColumnHeader>
              <ColumnHeader />
              <ColumnHeader>Then</ColumnHeader>
              <ColumnHeader />
            </TableHeader>
            <div ref={list} role="rowgroup" className={styles.rows} style={{ height: rows.getTotalSize() }}>
              {rows.getVirtualItems().map((v) => {
                const item = items[v.index]
                return (
                  <div key={v.key} ref={rows.measureElement} data-index={v.index} role="presentation" className={styles.slot} style={{ transform: `translateY(${v.start - rows.options.scrollMargin}px)` }}>
                    {'stage' in item ? (
                      <TableRow group className={cx(v.index === 0 && styles.firstStage)}>
                        <TableCell className={styles.stageName}>{item.stage.label}<span>{item.stage.hint} · {plural(item.count, 'rule')}</span></TableCell>
                      </TableRow>
                    ) : (
                      <RuleRow item={item} selected={selected.has(item.rule.id)} onToggle={toggle} onRemove={remove} />
                    )}
                  </div>
                )
              })}
            </div>
          </Table>
        )}
      </Pane>
    </>
  )
}
