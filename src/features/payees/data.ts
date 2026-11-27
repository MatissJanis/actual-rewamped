import { useQuery } from '@tanstack/react-query'
import { queryClient } from '../../data'
import { send } from '../../engine'

/**
 * Ids of payees no transaction uses. The engine takes seconds over this with thousands of payees, so it is `lazy`: fetched when
 * the screen opens and after the edits that can change it (`refreshOrphans`), not after every rename or star.
 */
export const refreshOrphans = () => queryClient.refetchQueries({ queryKey: ['payees', 'orphaned'] })
export const useOrphanedPayees = () => useQuery({ queryKey: ['payees', 'orphaned'], meta: { lazy: true }, queryFn: async () => new Set((await send('payees-get-orphaned')).map((p) => p.id)) })

/** How many rules mention each payee, by payee id. */
export const usePayeeRuleCounts = () => useQuery({ queryKey: ['payees', 'rule-counts'], queryFn: () => send('payees-get-rule-counts') })
