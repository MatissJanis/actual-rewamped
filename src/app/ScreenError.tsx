import { useRouteError } from 'react-router'
import { Button, EmptyState, Pane } from '../ui'

/** A screen that threw while rendering (or whose code could not be fetched). The shell around it keeps working. */
export function ScreenError() {
  const error = useRouteError()
  return (
    <Pane main>
      <EmptyState icon="warn" title="This screen hit a problem" action={<Button variant="accent" onPress={() => location.reload()}>Reload</Button>}>
        {error instanceof Error ? error.message : 'Something unexpected happened.'} Your data is safe. Reload, or pick another screen from the bar above.
      </EmptyState>
    </Pane>
  )
}
