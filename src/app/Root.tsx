import { useLayoutEffect } from 'react'
import { useNavigate } from 'react-router'
import { useBudgetFile, usePrefs } from '../data'
import { Welcome } from '../features/files/Welcome'
import { ConfirmHost, EmptyState, Logo, Notifications, Toaster } from '../ui'
import styles from './Root.module.css'
import { Shell } from './Shell'

function Splash() {
  return <div className={styles.splash} role="status" aria-label="Loading"><Logo size={56} /></div>
}

function Opened() {
  const prefs = usePrefs()
  if (prefs.isPending) return <Splash />
  // Remount everything when the number or date format changes, so every formatted value redraws.
  const p = prefs.data
  return <Shell key={[p?.numberFormat, p?.hideFraction, p?.dateFormat, p?.['flags.currency'], p?.defaultCurrencyCode, p?.currencySymbolPosition, p?.currencySpaceBetweenAmountAndSymbol].join('|')} />
}

/** The gate: no budget open shows the picker, otherwise the app. */
export function Root() {
  const file = useBudgetFile()
  const navigate = useNavigate()
  const closed = !file.isPending && !file.data
  useLayoutEffect(() => {
    if (!file.data) document.documentElement.dataset.section = 'budget'
    // A closed budget's address (an account or report id) means nothing in the next one: the picker lives at the root.
    if (closed && location.pathname !== '/') void navigate('/', { replace: true })
  }, [file.data, closed, navigate])

  return (
    <>
      {file.isPending ? <Splash /> : file.isError ? (
        <EmptyState icon="warn" title="Actual could not start">{file.error.message}. Reload the page to try again.</EmptyState>
      ) : file.data ? <Opened /> : <Welcome />}
      <Notifications />
      <Toaster />
      <ConfirmHost />
    </>
  )
}
