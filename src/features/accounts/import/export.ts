import { q } from '@actual-app/core/shared/query'
import type { Query } from '@actual-app/core/shared/query'
import { send } from '../../../engine'
import { toast } from '../../../ui'
import { filteredQuery } from '../queries'
import type { Spec } from '../queries'

/** Run the engine's CSV export (Actual's columns, splits spelled out) over a query and hand the file to the browser. */
async function exportCsv(query: Query, name?: string) {
  try {
    const csv = await send('transactions-export-query', { query: query.serialize() })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    a.download = `${name?.replace(/[()]/g, '').replace(/\s+/g, '-') || 'transactions'}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    toast(`Exported to ${a.download}`)
  } catch (e) {
    toast((e as { message?: string } | null)?.message || 'The export failed', { tone: 'error' })
  }
}

/** Everything the current view shows (its account or group, search and filters), newest first. */
export const exportView = async (spec: Spec, name?: string) => exportCsv((await filteredQuery(spec)).orderBy({ date: 'desc' }).orderBy({ sort_order: 'desc' }), name)
/** Only these transactions (with their split lines). */
export const exportSelected = (ids: string[]) => exportCsv(q('transactions').filter({ $or: [{ id: { $oneof: ids } }, { parent_id: { $oneof: ids } }] }).orderBy({ date: 'desc' }).orderBy({ sort_order: 'desc' }), 'selected-transactions')
