import { QueryClient } from '@tanstack/react-query'

/** The app's one query client (also restored from and saved to the browser, see query-persist). */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, refetchOnWindowFocus: false } },
})

/** As long as the saved cache is kept (query-persist's MAX_AGE_MS). */
const KEEP_MS = 7 * 24 * 60 * 60_000

/**
 * The Listen start page's rows (and what they wait for) stay in the cache, and so in the saved copy, even while no page
 * shows them: otherwise a few minutes elsewhere (Watch, a long album) dropped them after five minutes, and the next
 * start over mobile data built the page from nothing. Kept, they show at once and are refreshed in the background.
 */
for (const key of [
  'views',
  'user-config',
  'listen-library',
  'listen-recent-albums',
  'listen-newest',
  'home-mixes',
  'playlists',
  'playlist-preview',
  'listening-stats',
  'followed-artists',
  'taste-sources',
]) {
  queryClient.setQueryDefaults([key], { gcTime: KEEP_MS })
}
