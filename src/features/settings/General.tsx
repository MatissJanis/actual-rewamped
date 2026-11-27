import { useState } from 'react'
import { currencies, getCurrency } from '@actual-app/core/shared/currencies'
import { numberFormats } from '@actual-app/core/shared/util'
import { invalidateAll, useBudgetFile, useFeatureFlag, usePrefs, usePrivacy } from '../../data'
import { send } from '../../engine'
import { money } from '../../format'
import { Button, FormRow, FormSection, Select, Switch, TextField, confirm, getTheme, setTheme, toast } from '../../ui'
import type { Theme } from '../../ui'
import styles from './Settings.module.css'
import { setPref } from './prefs'

const dateFormats = ['MM/dd/yyyy', 'dd/MM/yyyy', 'yyyy-MM-dd', 'MM.dd.yyyy', 'dd.MM.yyyy', 'dd-MM-yyyy'].map((id) => ({ id, label: id.toUpperCase() }))
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((label, i) => ({ id: String(i), label }))
const themes: { id: Theme; label: string }[] = [{ id: 'auto', label: 'System' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }, { id: 'midnight', label: 'Midnight' }]

function BudgetName() {
  const { data: file } = useBudgetFile()
  return <NameField key={file?.budgetName} current={file?.budgetName ?? ''} />
}

function NameField({ current }: { current: string }) {
  const [name, setName] = useState(current)
  async function save() {
    const next = name.trim()
    if (!next || next === current) return setName(current)
    try {
      await send('save-prefs', { budgetName: next })
      toast('Budget renamed')
    } catch {
      toast('The name could not be saved because the server did not answer. Try again when you are online.', { tone: 'error' })
      setName(current)
    }
    await invalidateAll()
  }
  return (
    <FormRow label="Budget name" description="Shown in the budget list and, for synced budgets, on the server.">
      <TextField aria-label="Budget name" value={name} onChange={setName} onBlur={() => void save()} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLElement).blur()} className={styles.wide} />
    </FormRow>
  )
}

function Currency() {
  const { data: prefs = {} } = usePrefs()
  const code = prefs.defaultCurrencyCode ?? ''
  const before = prefs.currencySymbolPosition ? prefs.currencySymbolPosition === 'before' : getCurrency(code).symbolFirst
  async function pick(next: string) {
    const c = getCurrency(next)
    await setPref('defaultCurrencyCode', next)
    if (next) {
      // like Actual: a currency brings its usual number format and symbol side with it
      await setPref('numberFormat', c.numberFormat)
      await setPref('currencySymbolPosition', c.symbolFirst ? 'before' : 'after')
    }
  }
  return (
    <FormSection title="Currency">
      <FormRow label="Default currency" description="Adds the symbol to every amount and sets the usual number format for it. Amounts are not converted.">
        <Select aria-label="Default currency" className={styles.wide} value={code} onChange={(v) => void pick(v)} items={currencies.map((c) => ({ id: c.code, label: c.code ? `${c.code} · ${c.name}` : 'None' }))} />
      </FormRow>
      {code && (
        <>
          <FormRow label="Symbol position" description={`Now: ${money(-123456)}`}>
            <Select aria-label="Symbol position" value={before ? 'before' : 'after'} onChange={(v) => void setPref('currencySymbolPosition', v)} items={[{ id: 'before', label: 'Before the amount' }, { id: 'after', label: 'After the amount' }]} />
          </FormRow>
          <FormRow label="Space between amount and symbol">
            <Switch aria-label="Space between amount and symbol" isSelected={prefs.currencySpaceBetweenAmountAndSymbol === 'true'} onChange={(v) => void setPref('currencySpaceBetweenAmountAndSymbol', String(v))} />
          </FormRow>
        </>
      )}
    </FormSection>
  )
}

/** Budget name, number and date formats, currency, appearance and the budget type. */
export function General() {
  const { data: prefs = {} } = usePrefs()
  const currencyOn = useFeatureFlag('currency')
  const [privacy, togglePrivacy] = usePrivacy()
  const [theme, setThemeState] = useState(getTheme)
  const hideFraction = prefs.hideFraction === 'true'
  const tracking = prefs.budgetType === 'tracking'

  async function switchType() {
    const ok = await confirm({
      title: tracking ? 'Switch to envelope budgeting?' : 'Switch to tracking budgeting?',
      body: tracking
        ? 'Envelope budgeting gives every unit of income a job and carries what is left in each category to the next month. Nothing is deleted, but the amounts you budgeted are kept separately for each budget type, so the envelope budget starts from its own numbers.'
        : 'Tracking budgeting compares what you planned with what you spent each month, without carrying balances forward or "To Budget". Nothing is deleted, but the amounts you budgeted are kept separately for each budget type, so the tracking budget starts from its own numbers.',
      confirmLabel: tracking ? 'Switch to envelope' : 'Switch to tracking',
    })
    if (ok) await setPref('budgetType', tracking ? 'envelope' : 'tracking').then(() => toast(`This is now ${tracking ? 'an envelope' : 'a tracking'} budget`))
  }

  return (
    <>
      <FormSection title="Budget">
        <BudgetName />
        <FormRow label={tracking ? 'Tracking budgeting' : 'Envelope budgeting'} description={tracking ? 'You plan each month and compare it with what happened. Balances do not carry over.' : 'Every bit of income gets a job, and what a category has left rolls into next month. Recommended.'}>
          <Button onPress={() => void switchType()}>Switch to {tracking ? 'envelope' : 'tracking'} budgeting</Button>
        </FormRow>
      </FormSection>

      <FormSection title="Formatting">
        <FormRow label="Number format" description={`Applies everywhere right away. Now: ${money(123456)}`}>
          <Select aria-label="Number format" value={prefs.numberFormat ?? 'comma-dot'} onChange={(v) => void setPref('numberFormat', v)} items={numberFormats.map((f) => ({ id: f.value, label: hideFraction ? f.labelNoFraction : f.label }))} />
        </FormRow>
        <FormRow label="Hide decimal places" description="Show whole amounts only. Nothing is rounded in your data.">
          <Switch aria-label="Hide decimal places" isSelected={hideFraction} onChange={(v) => void setPref('hideFraction', String(v))} />
        </FormRow>
        <FormRow label="Date format">
          <Select aria-label="Date format" value={prefs.dateFormat ?? 'MM/dd/yyyy'} onChange={(v) => void setPref('dateFormat', v)} items={dateFormats} />
        </FormRow>
        <FormRow label="First day of the week" description="Where calendars start.">
          <Select aria-label="First day of the week" value={prefs.firstDayOfWeekIdx ?? '0'} onChange={(v) => void setPref('firstDayOfWeekIdx', v)} items={weekdays} />
        </FormRow>
      </FormSection>

      {currencyOn && <Currency />}

      <FormSection title="Appearance">
        <FormRow label="Theme" description="System follows your device. Midnight is a deeper dark with stronger contrast. Kept in this browser.">
          <Select aria-label="Theme" value={theme} onChange={(v) => (setTheme(v), setThemeState(v))} items={themes} />
        </FormRow>
        <FormRow label="Language" description="English is the only language for now. Translations come later.">
          <Select aria-label="Language" value="en" onChange={() => {}} items={[{ id: 'en', label: 'English' }]} isDisabled />
        </FormRow>
        <FormRow label="Hide amounts" description="Privacy mode blurs every amount until you point at it. Also in the Actual menu.">
          <Switch aria-label="Hide amounts" isSelected={privacy} onChange={() => void togglePrivacy()} />
        </FormRow>
      </FormSection>
    </>
  )
}
