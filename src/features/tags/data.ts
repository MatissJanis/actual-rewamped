import { useQuery } from '@tanstack/react-query'
import { q } from '@actual-app/core/shared/query'
import { extractTagsFromText } from '@actual-app/core/shared/tags'
import { send } from '../../engine'

export const useTags = () => useQuery({ queryKey: ['tags'], queryFn: () => send('tags-get') })

async function fetchTagCounts() {
  const { data } = (await send('query', q('transactions').filter({ notes: { $like: '%#%' } }).select(['notes']).serialize())) as { data: { notes: string }[] }
  const counts = new Map<string, number>()
  for (const { notes } of data) for (const tag of extractTagsFromText(notes)) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return counts
}
/** How many transactions carry each tag in their notes, by tag name. */
export const useTagCounts = () => useQuery({ queryKey: ['tags', 'counts'], queryFn: fetchTagCounts })

// Tag colours are data, not styling: Actual stores a hex string per tag and every Actual client reads it,
// so these stay hex rather than OKLCH tokens. One per hue of the app's palette, plus a neutral.
export const TAG_COLOURS = [
  { name: 'Red', value: '#E5484D' }, { name: 'Orange', value: '#F76B15' }, { name: 'Amber', value: '#E2A336' }, { name: 'Green', value: '#46A758' },
  { name: 'Teal', value: '#12A594' }, { name: 'Cyan', value: '#00A2C7' }, { name: 'Blue', value: '#3E63DD' }, { name: 'Violet', value: '#6E56CF' },
  { name: 'Purple', value: '#8E4EC6' }, { name: 'Magenta', value: '#D6409F' }, { name: 'Pink', value: '#E93D82' }, { name: 'Grey', value: '#687076' },
]

/** A tag name: anything without spaces or `#`, as the engine requires. */
export const isTagName = (name: string) => /^[^#\s]+$/.test(name)
