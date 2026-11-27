import type { SummaryContent, SummaryWidget } from '@actual-app/core/types/models'
import { money } from '../../format'
import { AnimatedNumber, Button, Link, Meter, Pane, Select, Skeleton, Stats, Switch } from '../../ui'
import { XYChart } from './charts'
import { dateBetween, drillFor, summary, useReport, rangeText, useRange, useWidgetMeta } from './data'
import { Drench, Filters, Missing, RangeControl, ReportHeader } from './parts'
import styles from './parts.module.css'

type Meta = Partial<NonNullable<SummaryWidget['meta']>>
const kinds = [
  { id: 'sum', label: 'Sum' },
  { id: 'avgPerMonth', label: 'Average per month' },
  { id: 'avgPerYear', label: 'Average per year' },
  { id: 'avgPerTransact', label: 'Average per transaction' },
  { id: 'percentage', label: 'Percentage of' },
] as const

function parse(text: string | undefined): SummaryContent {
  try {
    const c = JSON.parse(text ?? '') as SummaryContent
    if (kinds.some((k) => k.id === c.type)) return c
  } catch {
    // an unreadable widget falls back to a plain sum
  }
  return { type: 'sum' }
}

function useSummary(meta: Meta) {
  const [start, end] = useRange(meta.timeFrame)
  const content = parse(meta.content)
  return { content, ...useReport('summary', { start, end, conditions: meta.conditions, conditionsOp: meta.conditionsOp, content }, summary) }
}
/** AnimatedNumber counts in whole numbers, so a percentage travels as hundredths. */
const whole = (d: { total: number; percent: boolean }) => Math.round(d.percent ? d.total * 100 : d.total)
const show = (percent: boolean) => (n: number) => (percent ? `${(n / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`.replace('-', '−') : money(n))

/**
 * The number, with the shape behind it: the months that make up a sum, the months against their average,
 * or how much of the whole a percentage is. Each kind of summary gets its own small picture.
 */
export function SummaryCard({ widget }: { widget: SummaryWidget }) {
  const { data, content } = useSummary(widget.meta ?? {})
  if (!data) return <Skeleton />
  const kind = kinds.find((k) => k.id === content.type)?.label
  const bars = data.monthly.length >= 3 && (content.type === 'sum' || content.type === 'avgPerMonth')
  const sign = data.dividend < 0 ? -1 : 1
  return (
    <div className={styles.summary}>
      {!bars && !data.percent && <span />}
      {bars && (
        <div className={styles.spark}>
          <XYChart
            bare
            aria-label={`${kind} by month: ${data.monthly.map((m) => `${m.title} ${money(m.value)}`).join(', ')}`}
            labels={data.monthly.map((m) => m.label)}
            titles={data.monthly.map((m) => m.title)}
            series={[
              { name: 'Month', type: 'bar', color: 'color-mix(in oklab, var(--accent) 55%, var(--surface))', values: data.monthly.map((m) => m.value * sign) },
              ...(content.type === 'avgPerMonth' ? [{ name: 'Average', dashed: true, color: 'var(--accent)', values: data.monthly.map(() => Math.round(data.total) * sign) }] : []),
            ]}
          />
        </div>
      )}
      {data.percent && <Meter className={styles.share} value={Math.abs(data.total) / 100} label={`${kind}`} />}
      <span data-money=""><AnimatedNumber className={styles.fit} value={whole(data)} format={show(data.percent)} /></span>
      <span className={styles.quiet}>{content.type === 'avgPerTransact' ? `Average of ${data.count.toLocaleString()} transactions` : kind} · {rangeText(data.start, data.end)}</span>
    </div>
  )
}

export function SummaryScreen() {
  const { meta, update, state } = useWidgetMeta<SummaryWidget>('summary-card')
  const { data, content } = useSummary(meta)
  if (state === 'missing') return <Missing />
  const set = (c: SummaryContent) => update({ content: JSON.stringify(c) })
  return (
    <>
      <ReportHeader title={meta.name || 'Summary'} onRename={(name) => update({ name })}>
        <RangeControl value={meta.timeFrame} onChange={(timeFrame) => update({ timeFrame })} />
        <Select
          aria-label="Show"
          items={[...kinds]}
          value={content.type}
          onChange={(type) => set(type === 'percentage' ? { type, divisorConditions: [], divisorConditionsOp: 'and', fontSize: content.fontSize } : { type, fontSize: content.fontSize })}
        />
        <Filters conditions={meta.conditions} conditionsOp={meta.conditionsOp} onChange={update} />
      </ReportHeader>
      <Drench hero className={styles.summaryHero}>
        <span className={styles.drenchLabel}>{kinds.find((k) => k.id === content.type)?.label}{data ? ` · ${rangeText(data.start, data.end)}` : ''}</span>
        {data ? <span data-money=""><AnimatedNumber className={styles.figureXl} value={whole(data)} format={show(data.percent)} /></span> : <Skeleton />}
      </Drench>
      <Pane main padded>
        <h2 className={styles.h2}>How it adds up</h2>
        {content.type === 'percentage' && (
          <div className={styles.controls}>
            <span className={styles.inlineLabel}>Divide by transactions where</span>
            <Filters label="Add" conditions={content.divisorConditions} conditionsOp={content.divisorConditionsOp} onChange={(f) => set({ ...content, divisorConditions: f.conditions, divisorConditionsOp: f.conditionsOp })} />
            <Switch isSelected={!!content.divisorAllTimeDateRange} onChange={(v) => set({ ...content, divisorAllTimeDateRange: v })}>Over all time</Switch>
          </div>
        )}
        {data && (
          <div className={styles.controls}>
            <Stats
              items={[
                { label: content.type === 'percentage' ? 'Matching' : 'Sum of matching transactions', value: <span data-money="">{money(data.dividend)}</span> },
                ...(content.type === 'sum' ? [] : [{ label: content.type === 'percentage' ? 'Out of' : content.type === 'avgPerTransact' ? 'Transactions' : content.type === 'avgPerYear' ? 'Years' : 'Months', value: content.type === 'percentage' ? <span data-money="">{money(data.divisor)}</span> : data.divisor.toLocaleString(undefined, { maximumFractionDigits: 2 }) }]),
              ]}
            />
            <Link to={drillFor(meta, [...dateBetween(data.start, data.end)])}><Button>See the transactions</Button></Link>
          </div>
        )}
      </Pane>
    </>
  )
}
