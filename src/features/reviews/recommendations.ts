import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'
import { ItemFields } from '@jellyfin/sdk/lib/generated-client/models'
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuthedSession } from '@/features/auth/session'
import { useLumioFetch, type SocialPerson } from '@/features/social/social'
import type { Media, ReviewTarget } from './reviews'

/**
 * Recommendations (see server/src/recommendations.ts): someone suggests a film or series to people on the server. The
 * recipient sees it on the title's page and, for titles in the library, on the home screen.
 */
export interface Recommendation {
  id: string
  from: SocialPerson
  to: SocialPerson
  media: Media
  title: string
  year: number | null
  poster: string | null
  itemId: string | null
  note: string
  created: number
  dismissed: boolean
}

export type RecommendFrom = 'everyone' | 'following' | 'friends' | 'nobody'

export const NOTE_LIMIT = 500

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(`Lumio server ${response.status}`)
  return (response.status === 204 ? undefined : await response.json()) as T
}

/** What was recommended to the user (not those they put away). */
export function useReceivedRecommendations(enabled = true) {
  const request = useLumioFetch()
  return useQuery({
    queryKey: ['recommendations', 'received'],
    enabled,
    retry: false,
    staleTime: 60_000,
    queryFn: async () => json<Recommendation[]>(await request('/me/recommendations')),
  })
}

export function useSentRecommendations() {
  const request = useLumioFetch()
  return useQuery({ queryKey: ['recommendations', 'sent'], retry: false, queryFn: async () => json<Recommendation[]>(await request('/me/recommendations/sent')) })
}

/** A title's recommendations to and from the user. */
export function useMediaRecommendations(media: Media | null) {
  const request = useLumioFetch()
  return useQuery({
    queryKey: ['recommendations', 'media', media],
    enabled: !!media,
    retry: false,
    queryFn: async () => json<{ received: Recommendation[]; sent: Recommendation[] }>(await request(`/recommendations/media/${encodeURIComponent(media!)}`)),
  })
}

/** Whom the user may recommend something to. */
export function useRecommendablePeople(enabled: boolean) {
  const request = useLumioFetch()
  return useQuery({
    queryKey: ['recommendations', 'people'],
    enabled,
    retry: false,
    staleTime: 60_000,
    queryFn: async () => json<SocialPerson[]>(await request('/recommendations/people')),
  })
}

export function useRecommend() {
  const request = useLumioFetch()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ target, to, note }: { target: ReviewTarget; to: string[]; note: string }) =>
      json<{ sent: string[]; refused: string[] }>(await request('/recommendations', { method: 'POST', body: JSON.stringify({ ...target, to, note }) })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['recommendations'] }),
  })
}

export function useDismissRecommendation() {
  const request = useLumioFetch()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, dismissed }: { id: string; dismissed: boolean }) =>
      json<void>(await request(`/recommendations/${id}/dismissed`, { method: 'PUT', body: JSON.stringify({ dismissed }) })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['recommendations'] }),
  })
}

export function useDeleteRecommendation() {
  const request = useLumioFetch()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => json<void>(await request(`/recommendations/${id}`, { method: 'DELETE' })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['recommendations'] }),
  })
}

/**
 * The library titles recommended to the user, newest first, as Jellyfin items for the home screen (with who recommended
 * each). Titles outside the library aren't on the home screen; their page and the list show them.
 */
export function useRecommendedItems(enabled: boolean) {
  const { api, session } = useAuthedSession()
  const received = useReceivedRecommendations(enabled)
  const ids = [...new Set((received.data ?? []).map((entry) => entry.itemId).filter((id): id is string => !!id))]
  const items = useQuery({
    queryKey: ['recommendations', 'items', session.userId, ids],
    enabled: enabled && ids.length > 0,
    staleTime: 60_000,
    queryFn: async (): Promise<BaseItemDto[]> => {
      const found = (await getLibraryApi(api).getItems({ userId: session.userId, ids, fields: [ItemFields.Overview, ItemFields.PrimaryImageAspectRatio, ItemFields.ProviderIds] })).data.Items ?? []
      const order = new Map(ids.map((id, index) => [id, index]))
      return found.sort((a, b) => (order.get(a.Id!) ?? 0) - (order.get(b.Id!) ?? 0))
    },
  })
  const fromByItem = new Map<string, SocialPerson[]>()
  for (const entry of received.data ?? []) {
    if (!entry.itemId) continue
    fromByItem.set(entry.itemId, [...(fromByItem.get(entry.itemId) ?? []), entry.from])
  }
  return {
    items: ids.length ? (items.data ?? []) : [],
    loading: received.isLoading || (ids.length > 0 && items.isLoading),
    fromByItem,
  }
}
