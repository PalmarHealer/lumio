import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'
import { BaseItemKind, ItemFields } from '@jellyfin/sdk/lib/generated-client/models'
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuthedSession } from '@/features/auth/session'
import { relayedImage, useLumioFetch, type LumioFetch, type SocialPerson } from '@/features/social/social'
import { useLocale } from '@/lib/i18n'
import { hasService, ownKey } from '@/lib/services'

/**
 * Reviews of films and series, kept on the Lumio server (see server/src/reviews.ts): each person rates and writes about
 * a title once, in the library or not. A title is named by its TMDb id (`movie:603`, `tv:1396`), so a review written
 * from TMDb's search and one written on the library's page land on the same title; library items TMDb doesn't know go
 * by their Jellyfin id (`jf:<id>`).
 */
export type Media = string
export type ReviewVisibility = 'public' | 'friends' | 'private'

export interface Review {
  id: string
  user: SocialPerson
  media: Media
  title: string
  year: number | null
  /** TMDb's poster path, for titles outside the library. */
  poster: string | null
  /** The library item, when the title is in Jellyfin. */
  itemId: string | null
  /** 1–10, or none. */
  rating: number | null
  /** For others, blacked-out words come as blocks (the server never sends them). */
  text: string
  spoiler: boolean
  created: number
  updated: number
  /** Stretches of `text` an administrator blacked out. */
  redacted: Array<{ start: number; end: number }>
  /** Blacked-out words not in the text right now (author and administrators only). */
  dormant?: string[]
  moderated: boolean
  /** Hidden by an administrator (author and administrators only). */
  removed?: boolean
}

export interface ReviewInput {
  title: string
  year: number | null
  poster: string | null
  itemId: string | null
  rating: number | null
  text: string
  spoiler: boolean
}

/** What a review is about, as the editor needs it. */
export interface ReviewTarget {
  media: Media
  title: string
  year: number | null
  poster: string | null
  itemId: string | null
}

export const REVIEW_TEXT_LIMIT = 5000

/** The title a library item stands for, or null for what can't be reviewed (episodes, music …). */
export function mediaOf(item: BaseItemDto | null | undefined): Media | null {
  if (!item?.Id) return null
  const kind = item.Type === 'Movie' ? 'movie' : item.Type === 'Series' ? 'tv' : null
  if (!kind) return null
  const tmdb = item.ProviderIds?.Tmdb
  return tmdb && /^\d+$/.test(tmdb) ? `${kind}:${tmdb}` : `jf:${item.Id.replace(/-/g, '').toLowerCase()}`
}

export function targetOf(item: BaseItemDto): ReviewTarget | null {
  const media = mediaOf(item)
  if (!media) return null
  return { media, title: item.Name ?? '', year: item.ProductionYear ?? null, poster: null, itemId: item.Id!.replace(/-/g, '').toLowerCase() }
}

/** Where a reviewed title's page is: the library's, else Lumio's page for titles outside it. */
export function reviewHref(review: Pick<Review, 'media' | 'itemId'>) {
  const [kind, id] = review.media.split(':')
  if (review.itemId) return kind === 'tv' ? `/show/${review.itemId}` : `/movie/${review.itemId}`
  if (kind === 'movie' || kind === 'tv') return `/title/${kind}/${id}`
  return `/item/${id}`
}

/** A poster for a reviewed title: the library's picture, else TMDb's (through the Lumio server). */
export function reviewPoster(basePath: string, review: Pick<Review, 'poster' | 'itemId'>, height = 300) {
  if (review.poster) return relayedImage(`https://image.tmdb.org/t/p/${height > 400 ? 'w500' : 'w342'}${review.poster}`)
  if (review.itemId) return `${basePath}/Items/${review.itemId}/Images/Primary?fillHeight=${height}&quality=90`
  return undefined
}

async function json<T>(response: Response | null): Promise<T> {
  if (!response?.ok) throw Object.assign(new Error(`Lumio server ${response?.status ?? 'unavailable'}`), { status: response?.status })
  return (response.status === 204 ? undefined : await response.json()) as T
}

// ---- reading ----

export function useMyReviews() {
  const request = useLumioFetch()
  return useQuery({ queryKey: ['reviews', 'mine'], retry: false, queryFn: async () => json<Review[]>(await request('/me/reviews')) })
}

/** The user's own review of a title and those of people they follow (as their settings allow). */
export function useMediaReviews(media: Media | null) {
  const request = useLumioFetch()
  return useQuery({
    queryKey: ['reviews', 'media', media],
    enabled: !!media,
    retry: false,
    queryFn: async () => json<{ own: Review | null; others: Review[] }>(await request(`/reviews/media/${encodeURIComponent(media!)}`)),
  })
}

/** Just the colour of a rating, for an icon. */
export const scoreText = (value: number) => (value >= 8 ? 'text-emerald-500' : value >= 6 ? 'text-lime-500' : value >= 4 ? 'text-amber-500' : 'text-red-500')

/** The average rating of the user's own review and those they see (removed ones don't count), or null without any. */
export function averageRating(data: { own: Review | null; others: Review[] } | undefined) {
  const rated = [data?.own ?? null, ...(data?.others ?? [])].filter((review): review is Review => !!review && review.rating !== null && !review.removed)
  if (!rated.length) return null
  return { value: Math.round((rated.reduce((sum, review) => sum + review.rating!, 0) / rated.length) * 10) / 10, count: rated.length }
}

/** Someone's reviews; fails with status 403 when they don't share them with the user. */
export function useUserReviews(userId: string | undefined) {
  const request = useLumioFetch()
  return useQuery({
    queryKey: ['reviews', 'user', userId],
    enabled: !!userId,
    retry: false,
    queryFn: async () => json<Review[]>(await request(`/users/${userId}/reviews`)),
  })
}

/** The newest reviews of the people the user follows. */
export function useReviewFeed() {
  const request = useLumioFetch()
  return useInfiniteQuery({
    queryKey: ['reviews', 'feed'],
    initialPageParam: '',
    retry: false,
    queryFn: async ({ pageParam }) => json<Review[]>(await request(`/reviews/feed${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ''}`)),
    getNextPageParam: (last) => (last.length >= 50 ? `${last[last.length - 1]!.updated}:${last[last.length - 1]!.id}` : undefined),
  })
}

// ---- writing ----

export function useSaveReview() {
  const request = useLumioFetch()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ media, input }: { media: Media; input: ReviewInput }) =>
      json<Review>(await request(`/me/reviews/${encodeURIComponent(media)}`, { method: 'PUT', body: JSON.stringify(input) })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['reviews'] }),
  })
}

export function useDeleteReviews() {
  const request = useLumioFetch()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (media: Media[]) => json<{ deleted: number }>(await request('/me/reviews/delete', { method: 'POST', body: JSON.stringify({ media }) })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['reviews'] }),
  })
}

// ---- moderation (administrators) ----

export type ModerationFilter = 'all' | 'moderated' | 'hidden'

export function useModerationReviews(search: string, filter: ModerationFilter) {
  const request = useLumioFetch()
  return useInfiniteQuery({
    queryKey: ['reviews', 'admin', search, filter],
    initialPageParam: 0,
    retry: false,
    refetchOnMount: 'always',
    queryFn: async ({ pageParam }) =>
      json<{ total: number; rows: Review[] }>(await request(`/admin/reviews?${new URLSearchParams({ search, filter, offset: String(pageParam) })}`)),
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, page) => sum + page.rows.length, 0)
      return loaded < last.total ? loaded : undefined
    },
  })
}

export function useModerate() {
  const request = useLumioFetch()
  const queryClient = useQueryClient()
  const done = () => void queryClient.invalidateQueries({ queryKey: ['reviews'] })
  return {
    redact: useMutation({
      // `updated`: of the text the positions belong to (the server refuses them with 409 if it changed since).
      mutationFn: async ({ id, ranges, dormant, updated }: { id: string; ranges: Array<{ start: number; end: number }>; dormant: string[]; updated: number }) =>
        json<Review>(await request(`/admin/reviews/${id}/redactions`, { method: 'PUT', body: JSON.stringify({ ranges, dormant, updated }) })),
      onSuccess: done,
    }),
    hide: useMutation({
      mutationFn: async ({ id, hidden }: { id: string; hidden: boolean }) =>
        json<Review>(await request(`/admin/reviews/${id}/hidden`, { method: 'PUT', body: JSON.stringify({ hidden }) })),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => json<void>(await request(`/admin/reviews/${id}`, { method: 'DELETE' })),
      onSuccess: done,
    }),
  }
}

// ---- titles outside the library (TMDb) ----

export interface TmdbTitle {
  kind: 'movie' | 'tv'
  id: number
  title: string
  year: number | null
  poster: string | null
  backdrop: string | null
  overview: string
  genres: string[]
  rating: number | null
}

interface TmdbResult {
  id: number
  media_type?: string
  title?: string
  name?: string
  release_date?: string
  first_air_date?: string
  poster_path?: string | null
  backdrop_path?: string | null
  overview?: string
  genres?: Array<{ name: string }>
  vote_average?: number
  vote_count?: number
}

function titleOf(kind: 'movie' | 'tv', result: TmdbResult): TmdbTitle {
  const date = result.release_date || result.first_air_date || ''
  return {
    kind,
    id: result.id,
    title: result.title || result.name || '',
    year: /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null,
    poster: result.poster_path ?? null,
    backdrop: result.backdrop_path ?? null,
    overview: result.overview ?? '',
    genres: result.genres?.map((genre) => genre.name) ?? [],
    rating: result.vote_count ? (result.vote_average ?? null) : null,
  }
}

const tmdbLanguage = (locale: string) => (locale === 'de' ? 'de-DE' : 'en-US')

/**
 * Asks TMDb through the Lumio server (its key, cached for everyone) with the request React has from the first render
 * (the shared connection relayFetch uses comes a moment later, and a page opened directly asks before that); straight
 * from TMDb with the app's own key when the server can't help.
 */
async function tmdb<T>(request: LumioFetch, path: string, params: Record<string, string>): Promise<T> {
  const key = ownKey('tmdb')
  const query = new URLSearchParams({ ...params, ...(key ? { api_key: key } : {}) })
  let response = await request(`/relay/tmdb/${path}?${query}`).catch(() => null)
  if (!response || (!response.ok && response.status !== 404 && key)) response = await fetch(`https://api.themoviedb.org/3/${path}?${query}`)
  if (!response.ok) throw new Error(`TMDb ${response.status}`)
  return (await response.json()) as T
}

/** Whether titles outside the library can be looked up (a TMDb key at the Lumio server or in the app). */
export const canSearchTmdb = () => hasService('tmdb')

/**
 * Searches TMDb for films and series. Takes a name, an IMDb id (`tt0113277`) or a TMDb/IMDb address as well.
 */
export function useTmdbSearch(term: string) {
  const locale = useLocale()
  const request = useLumioFetch()
  const query = term.trim()
  return useQuery({
    queryKey: ['tmdb-search', locale, query],
    enabled: canSearchTmdb() && query.length > 1,
    staleTime: 10 * 60_000,
    placeholderData: (previous) => previous,
    queryFn: async (): Promise<TmdbTitle[]> => {
      const language = tmdbLanguage(locale)
      const address = query.match(/themoviedb\.org\/(movie|tv)\/(\d+)/)
      if (address) return [await tmdbTitle(request, address[1] as 'movie' | 'tv', address[2]!, language)]
      const imdb = query.match(/\btt\d{5,10}\b/)
      if (imdb) {
        const found = await tmdb<{ movie_results?: TmdbResult[]; tv_results?: TmdbResult[] }>(request, `find/${imdb[0]}`, { external_source: 'imdb_id', language })
        return [...(found.movie_results ?? []).map((result) => titleOf('movie', result)), ...(found.tv_results ?? []).map((result) => titleOf('tv', result))]
      }
      const found = await tmdb<{ results?: TmdbResult[] }>(request, 'search/multi', { query, language, include_adult: 'false' })
      return (found.results ?? []).filter((result) => result.media_type === 'movie' || result.media_type === 'tv').map((result) => titleOf(result.media_type as 'movie' | 'tv', result))
    },
  })
}

async function tmdbTitle(request: LumioFetch, kind: 'movie' | 'tv', id: string, language: string) {
  return titleOf(kind, await tmdb<TmdbResult>(request, `${kind}/${id}`, { language }))
}

export function useTmdbTitle(kind: 'movie' | 'tv' | undefined, id: string | undefined) {
  const locale = useLocale()
  const request = useLumioFetch()
  return useQuery({
    queryKey: ['tmdb-title', locale, kind, id],
    enabled: canSearchTmdb() && !!kind && !!id && /^\d+$/.test(id),
    staleTime: 24 * 60 * 60_000,
    retry: false,
    queryFn: () => tmdbTitle(request, kind!, id!, tmdbLanguage(locale)),
  })
}

/** The library's copy of a TMDb title, if there is one (found by name, matched by TMDb id). */
export function useLibraryMatch(title: TmdbTitle | undefined) {
  const { api, session } = useAuthedSession()
  return useQuery({
    queryKey: ['library-match', session.userId, title?.kind, title?.id],
    enabled: !!title,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const items =
        (
          await getLibraryApi(api).getItems({
            userId: session.userId,
            searchTerm: title!.title,
            recursive: true,
            includeItemTypes: [title!.kind === 'movie' ? BaseItemKind.Movie : BaseItemKind.Series],
            fields: [ItemFields.ProviderIds],
            limit: 50,
            enableTotalRecordCount: false,
          })
        ).data.Items ?? []
      return items.find((item) => item.ProviderIds?.Tmdb === String(title!.id)) ?? null
    },
  })
}

export const tmdbTarget = (title: TmdbTitle): ReviewTarget => ({ media: `${title.kind}:${title.id}`, title: title.title, year: title.year, poster: title.poster, itemId: null })

