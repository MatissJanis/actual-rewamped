import type { NewRuleEntity, RuleEntity, TransactionEntity } from '@actual-app/core/types/models'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { mutate } from '../../data'
import { send } from '../../engine'
import { date, money } from '../../format'
import { BackLink, Button, Checkbox, ColumnHeader, EmptyState, Icon, Link, PageHeader, Pane, Skeleton, Table, TableCell, TableHeader, TableRow, confirm, cx, toast, useGo } from '../../ui'
import { ActionsEditor } from './ActionsEditor'
import { ConditionsEditor } from './ConditionsEditor'
import { useDebounced, useMatches, useNames, useRules } from './data'
import { STAGES, newCondition, newSetAction, splitIndexOf } from './meta'
import type { Action, StageId } from './meta'
import styles from './RulesScreen.module.css'
import { Segmented } from './Segmented'

type Draft = NewRuleEntity & { id?: string }
type Errors = { conditionErrors: (string | null)[] | null; actionErrors: (string | null)[] | null }

/** A new rule, pre-filled from the address: `payee`, `imported_payee`, `account` become conditions; `category` becomes the action. */
function draftFrom(params: URLSearchParams): Draft {
  const conditions = (['payee', 'imported_payee', 'account'] as const).flatMap((f) => (params.get(f) ? [newCondition(f, params.get(f))] : []))
  const category = newSetAction('category')
  return { stage: null, conditionsOp: 'and', conditions: conditions.length ? conditions : [newCondition('payee')], actions: [{ ...category, value: params.get('category') } as Action] }
}

/** The rule editor screen: `/rules?id=<ruleId>`, or `/rules?id=new` (optionally with `payee`, `imported_payee`, `account`, `category`). */
export function RuleEditor({ id }: { id: string }) {
  const [params] = useSearchParams()
  const { data: rules } = useRules()
  const existing = rules?.find((r) => r.id === id)
  const back = params.get('payee') ? `/rules?payee=${params.get('payee')}` : '/rules'
  const isNew = id === 'new'

  return (
    <>
      <PageHeader kicker={<BackLink to={back}>Rules</BackLink>} title={isNew ? 'New rule' : 'Edit rule'} />
      {isNew ? <Editor initial={draftFrom(params)} back={back} />
        : existing ? <Editor initial={existing} back={back} />
        : rules ? <Pane main><EmptyState icon="rules" title="That rule is gone" action={<Link to="/rules"><Button variant="accent">All rules</Button></Link>}>It may have been deleted here or on another device.</EmptyState></Pane>
        : <Pane main padded><Skeleton height={34} /></Pane>}
    </>
  )
}

function Editor({ initial, back }: { initial: Draft; back: string }) {
  const go = useGo()
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState<Errors | null>(null)
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }))
    setErrors(null)
  }
  const schedule = draft.actions.find((a) => a.op === 'link-schedule')

  async function save() {
    setSaving(true)
    try {
      const result = await (draft.id ? mutate('rule-update', draft as RuleEntity) : mutate('rule-add', draft))
      if ('error' in result) return setErrors(result.error)
      toast(draft.id ? 'Rule saved' : 'Rule created')
      go(back)
    } catch {
      // mutate already showed the error
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!(await confirm({ title: 'Delete this rule?', body: 'Transactions it already changed stay as they are.', confirmLabel: 'Delete', danger: true }))) return
    await mutate('rule-delete', draft.id!).catch(() => {})
    go(back)
  }

  return (
    <>
      <Pane main className={styles.form}>
        <section className={styles.block}>
          <h2 className={styles.heading}>When<span>a transaction matches</span></h2>
          {schedule && <p className={styles.note}><Icon name="lock" size={16} />These conditions belong to a schedule. <Link to={`/schedules?id=${schedule.value}`}>Edit the schedule</Link> to change them.</p>}
          <ConditionsEditor value={draft.conditions} onChange={(conditions) => set({ conditions })} op={draft.conditionsOp} onOpChange={(conditionsOp) => set({ conditionsOp })} errors={errors?.conditionErrors} isReadOnly={!!schedule} />
        </section>
        <section className={styles.block}>
          <h2 className={styles.heading}>Then<span>change it like this</span></h2>
          <ActionsEditor value={draft.actions} onChange={(actions) => set({ actions })} errors={errors?.actionErrors} />
        </section>
        <section className={styles.block}>
          <h2 className={styles.heading}>Stage<span>when it runs among your other rules</span></h2>
          <div className={styles.stageRow}>
            <Segmented aria-label="Stage" items={STAGES} value={draft.stage ?? 'default'} onChange={(s: StageId) => set({ stage: s === 'default' ? null : s })} />
            <span>{STAGES.find((s) => s.id === (draft.stage ?? 'default'))!.hint}</span>
          </div>
        </section>
        <footer className={styles.footer}>
          {draft.id && !schedule && <Button variant="quiet" className={styles.remove} onPress={() => void remove()}><Icon name="trash" size={16} />Delete rule</Button>}
          <span className={styles.spacer} />
          <Button onPress={() => go(back)}>Cancel</Button>
          <Button variant="accent" isPending={saving} onPress={() => void save()}>{draft.id ? 'Save rule' : 'Create rule'}</Button>
        </footer>
      </Pane>
      <Preview draft={draft} onErrors={setErrors} />
    </>
  )
}

const SHOWN = 100

/** Live list of the transactions the draft's conditions match, and applying the draft's actions to them. */
function Preview({ draft, onErrors }: { draft: Draft; onErrors: (e: Errors | null) => void }) {
  const names = useNames()
  const conditions = useDebounced(draft.conditions)
  const { data: matches, isError, isPlaceholderData } = useMatches(conditions, draft.conditionsOp, draft.actions.some((a) => splitIndexOf(a) > 0))
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [applying, setApplying] = useState(false)
  const all = matches ?? []
  const picked = all.filter((t) => selected.has(t.id))
  const target = picked.length ? picked : all
  const toggle = (id: string) => setSelected((s) => new Set(s.has(id) ? [...s].filter((x) => x !== id) : [...s, id]))

  async function apply(transactions: TransactionEntity[]) {
    setApplying(true)
    try {
      const { error } = await send('rule-validate', draft)
      if (error) return onErrors(error)
      await mutate('rule-apply-actions', { transactions, actions: draft.actions })
      setSelected(new Set())
      toast(`Applied to ${transactions.length} transaction${transactions.length === 1 ? '' : 's'}`)
    } catch {
      // mutate already showed the error
    } finally {
      setApplying(false)
    }
  }

  return (
    <Pane>
      <div className={styles.previewHead}>
        <h2>Matching transactions</h2>
        {matches && <span className={styles.count}>{all.length}</span>}
        <span className={styles.spacer} />
        {all.length > 0 && (
          <Button isPending={applying} onPress={() => void apply(target)}>
            <Icon name="sparkle" size={16} />{picked.length ? `Apply to ${picked.length} selected` : `Apply to all ${all.length}`}
          </Button>
        )}
      </div>
      {isError ? <p className={styles.quiet}>These conditions cannot be previewed yet. Check the values above.</p>
        : matches === undefined ? <div className={styles.loading}><Skeleton height={34} /><Skeleton height={34} /></div>
        : matches === null ? <p className={styles.quiet}>Add a condition with a value to see which transactions it would catch.</p>
        : !all.length ? <p className={styles.quiet}>Nothing in your accounts matches yet. The rule will still run on new transactions.</p>
        : (
          <Table aria-label="Matching transactions" columns="24px 96px minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.3fr) 104px" className={cx(styles.table, isPlaceholderData && styles.stale)}>
            <TableHeader>
              <ColumnHeader><Checkbox aria-label="Select all matching transactions" isSelected={picked.length === all.length} isIndeterminate={picked.length > 0 && picked.length < all.length} onChange={(on) => setSelected(new Set(on ? all.map((t) => t.id) : []))} /></ColumnHeader>
              <ColumnHeader>Date</ColumnHeader>
              <ColumnHeader>Payee</ColumnHeader>
              <ColumnHeader>Account</ColumnHeader>
              <ColumnHeader>Category</ColumnHeader>
              <ColumnHeader>Notes</ColumnHeader>
              <ColumnHeader numeric>Amount</ColumnHeader>
            </TableHeader>
            {all.slice(0, SHOWN).map((t) => (
              <TableRow key={t.id} selected={selected.has(t.id)} onClick={() => toggle(t.id)}>
                <TableCell onClick={(e) => e.stopPropagation()}><Checkbox aria-label="Select transaction" isSelected={selected.has(t.id)} onChange={() => toggle(t.id)} /></TableCell>
                <TableCell muted>{date(t.date)}</TableCell>
                <TableCell strong>{t.payee ? names('payee', t.payee) : t.imported_payee}</TableCell>
                <TableCell muted>{names('account', t.account)}</TableCell>
                <TableCell muted>{t.category ? names('category', t.category) : t.is_parent ? 'Split' : ''}</TableCell>
                <TableCell muted>{t.notes}</TableCell>
                <TableCell numeric strong data-money="" className={t.amount > 0 ? styles.in : undefined}>{money(t.amount, { sign: true })}</TableCell>
              </TableRow>
            ))}
            {/* ponytail: shows the first 100; "apply to all" still covers every match. Virtualise if people need to scroll them all. */}
            {all.length > SHOWN && <p className={styles.more}>And {all.length - SHOWN} more, not shown.</p>}
          </Table>
        )}
    </Pane>
  )
}
