import { useQuery } from '@tanstack/react-query'
import { useLumioFetch, type SocialPerson } from './social'

/** People on this server whose name holds the term (the Lumio server knows everyone who used Lumio). */
export function usePeopleSearch(term: string) {
  const request = useLumioFetch()
  const query = term.trim()
  return useQuery({
    queryKey: ['people-search', query],
    enabled: query.length > 1,
    staleTime: 60_000,
    retry: false,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const response = await request(`/people/search?q=${encodeURIComponent(query)}`)
      return response.ok ? ((await response.json()) as SocialPerson[]) : []
    },
  })
}
