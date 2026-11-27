import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { mutate } from '../../data'
import { money, monthName } from '../../format'
import { AnimatedNumber, Button, Card, CardRow, Icon, Popover, PopoverTrigger, confetti, toast } from '../../ui'
import { num, run, targets } from './data'
import type { Sheet, View } from './data'
import { Line, MoveForm } from './panels'
import panel from './panels.module.css'
import styles from './ToBudgetCard.module.css'

const over = { '--c1': 'var(--card-over-c1)', '--c2': 'var(--card-over-c2)', '--c3': 'var(--card-over-c3)' } as CSSProperties

const Liquid = ({ level, sunk }: { level: number; sunk?: boolean }) => (
  <div className={styles.liquid} style={{ transform: `translateY(${(1 - level) * 100 + (sunk ? 8 : 0)}%)` }} aria-hidden="true">
    <svg className={styles.wave} viewBox="0 0 200 10" preserveAspectRatio="none"><path d="M0 5Q25 0 50 5T100 5T150 5T200 5V10H0Z" /></svg>
  </div>
)

/** Where To Budget comes from, and the things you can do with it: move it to a category, hold it for next month, or pull back an overbudget. */
function ToBudgetPanel({ view, sheet, close }: { view: View; sheet: Sheet; close: () => void }) {
  const month = sheet.month
  const toBudget = num(sheet, 'to-budget')
  const held = num(sheet, 'buffered')
  return (
    <div className={panel.panel}>
      <b className={panel.title}>{monthName(month)} in numbers</b>
      <Line label="Available funds" value={num(sheet, 'available-funds')} />
      <Line label="Overspent last month" value={num(sheet, 'last-month-overspent')} />
      <Line label="Budgeted" value={num(sheet, 'total-budgeted')} />
      <Line label="For next month" value={-held} />
      <hr className={panel.rule} />
      <Line strong label={toBudget < 0 ? 'Overbudgeted' : 'To Budget'} value={toBudget} />
      {toBudget > 0 && (
        <>
          <hr className={panel.rule} />
          <MoveForm label="Move" amount={toBudget} targetLabel="To" targets={targets(view, sheet)} cta="Move to category" onSubmit={(amount, category) => mutate('budget/transfer-available', { month, amount, category }).then(close)} />
          <hr className={panel.rule} />
          <MoveForm label="Hold for next month" amount={toBudget} cta="Hold" onSubmit={(amount) => mutate('budget/hold-for-next-month', { month, amount }).then(close)} />
        </>
      )}
      {toBudget < 0 && (
        <>
          <hr className={panel.rule} />
          <MoveForm
            label="Take back"
            amount={-toBudget}
            targetLabel="From"
            targets={targets(view, sheet, { funded: true })}
            cta="Cover overbudgeting"
            onSubmit={(amount, category) => mutate('budget/cover-overbudgeted', { month, category, amount, currencyCode: view.currency }).then(close)}
          />
        </>
      )}
      {held > 0 && <Button size="sm" onPress={() => { run(mutate('budget/reset-hold', { month })); close() }}>Release the {money(held)} held for next month</Button>}
    </div>
  )
}

/**
 * The card is the vessel: unassigned money sloshes inside it, and the goal is to pour it empty.
 * It drains as money is assigned, turns red when overbudgeted, and celebrates when it lands on exactly zero.
 */
export function ToBudgetCard({ view, sheet }: { view: View; /** May still be the previous month's while the next loads. */ sheet: Sheet }) {
  const month = sheet.month
  const toBudget = num(sheet, 'to-budget')
  const budgeted = -num(sheet, 'total-budgeted')
  const held = num(sheet, 'buffered')
  const pool = budgeted + Math.max(0, toBudget) // everything there is to hand out this month
  const host = useRef<HTMLDivElement>(null)
  const state = toBudget < 0 ? 'over' : toBudget === 0 && budgeted !== 0 ? 'zero' : 'left'
  // sqrt scale so small leftovers stay visible
  const level = toBudget === 0 ? 0 : toBudget < 0 ? 0.6 : Math.min(1, 0.1 + Math.sqrt(toBudget / pool))
  const assigned = pool > 0 ? Math.floor((budgeted / pool) * 100) : 0

  const last = useRef({ month, toBudget })
  useEffect(() => {
    const before = last.current
    last.current = { month, toBudget }
    if (before.month !== month || before.toBudget === 0 || state !== 'zero') return
    toast('Every cent has a job. Nicely done.')
    // wait for the liquid to drain and the card to turn green
    const t = setTimeout(() => host.current && confetti(host.current), 420)
    return () => clearTimeout(t)
  }, [month, toBudget, state])

  return (
    <div ref={host} data-state={state} className={styles.host}>
      <Card
        hero
        style={state === 'over' ? over : undefined}
        backdrop={<Liquid level={level} sunk={toBudget === 0} />}
        overlay={
          <>
            <div className={styles.done} aria-hidden={state !== 'zero'}>
              <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19" /><path d="M13 23l6 6 12-13" /></svg>
              <b>All assigned</b>
              <span>Every cent has a job.</span>
            </div>
            <div className={styles.more}>
              <PopoverTrigger>
                <Button variant="onColor" size="sm" iconOnly aria-label="To Budget details and actions"><Icon name="more" /></Button>
                <Popover aria-label="To Budget" placement="bottom end">{(close) => <ToBudgetPanel view={view} sheet={sheet} close={close} />}</Popover>
              </PopoverTrigger>
            </div>
          </>
        }
      >
        <CardRow>
          <span className={styles.label}>{toBudget < 0 ? 'Overbudgeted' : 'To Budget'}</span>
          <span className={styles.hint}>{toBudget < 0 ? 'Trim a category' : `${assigned}% assigned`}</span>
        </CardRow>
        <AnimatedNumber className={styles.amount} value={toBudget} duration={600} />
        <div data-money="" className={styles.foot}>{held > 0 ? `${money(held)} held for next month` : `${money(budgeted)} budgeted this month`}</div>
      </Card>
    </div>
  )
}

/** The tracking budget's hero: what was kept out of what came in. The liquid is the share of income still unspent. */
export function TrackingCard({ sheet }: { sheet: Sheet }) {
  const income = num(sheet, 'total-income')
  const saved = num(sheet, 'real-saved')
  const planned = num(sheet, 'total-saved')
  return (
    <div className={styles.host}>
      <Card hero style={saved < 0 ? over : undefined} backdrop={<Liquid level={saved <= 0 || income <= 0 ? (saved < 0 ? 0.6 : 0) : Math.min(1, 0.1 + saved / income)} />}>
        <CardRow>
          <span className={styles.label}>{saved < 0 ? 'Overspent' : 'Saved'}</span>
          <span data-money="" className={styles.hint}>{income > 0 && saved > 0 ? `${Math.round((saved / income) * 100)}% of income` : monthName(sheet.month)}</span>
        </CardRow>
        <AnimatedNumber className={styles.amount} value={saved} duration={600} />
        <div data-money="" className={styles.foot}>{planned < 0 ? `Budget overshoots income by ${money(-planned)}` : `${money(planned)} planned to save`}</div>
      </Card>
    </div>
  )
}
