import { useQuery } from '@tanstack/react-query'
import { useAuthedSession } from '@/features/auth/session'
import { useLumioFetch } from '@/features/social/social'

/** Someone's year in listening, as the Lumio server sums it up (server/src/wrapped.ts). */
export interface WrappedTrack {
  /** The library's song id, else the imported service's (`spotify:…`). */
  key: string
  title: string
  artist: string | null
  album: string | null
  /** The album's id in the library. */
  contextId: string | null
  minutes: number
  plays: number
  /** Minutes in each month (January first); zeros from an older server. */
  months: number[]
}

export interface Wrapped {
  year: number
  minutes: number
  plays: number
  tracks: number
  artists: number
  previousMinutes: number | null
  /** `peakMonth`: the month each was heard most in (0 = January); `months`: their minutes in each month; `tracks`: how many of their songs. */
  topArtists: Array<{ name: string; minutes: number; plays: number; peakMonth: number; months: number[]; tracks: number }>
  topTracks: WrappedTrack[]
  playlistKeys: string[]
  /** `key` is the album's id in the library, or `name:…` for an album only known by name. */
  topAlbums: Array<{ key: string; name: string | null; artist: string | null; sampleKey: string; minutes: number; plays: number; months: number[]; tracks: number }>
  topPodcasts: Array<{ name: string; minutes: number }>
  /** All podcast minutes. */
  podcastMinutes: number
  /**
   * Audio dramas and audiobooks (told apart from songs by their chapters; not among the songs, artists and albums), by
   * series or author: how many episodes or books, the one heard most, one of its chapters (`sampleKey`) for a cover.
   */
  topSpoken: Array<{ name: string; minutes: number; episodes: number; episode: string | null; sampleKey: string; contextId: string | null }>
  spokenMinutes: number
  months: number[]
  hours: number[]
  /** Monday first. */
  weekdays: number[]
  topDay: { date: string; minutes: number } | null
  firstTrack: (WrappedTrack & { at: number }) | null
  onRepeat: (WrappedTrack & { date: string }) | null
  newArtists: { count: number; top: { name: string; minutes: number } | null }
  sources: Record<string, number>
  /** Minutes on each day of the year (1 January first). */
  daily: number[]
  activeDays: number
  /** The longest run of days in a row with music ("YYYY-MM-DD"). */
  streak: { days: number; from: string; to: string } | null
  /** The share of the time between midnight and 4 in the morning (0..1). */
  lateNight: number
  /** The share of streams that were songs heard in an earlier year (0..1). */
  repeatShare: number
  /** The song come back to on the most different days. */
  comfort: (WrappedTrack & { days: number }) | null
}

/** The month and day Wrapped of the running year comes out (as on the server). */
export const WRAPPED_RELEASE = { month: 11, day: 12 }

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** The years with a Wrapped ready, newest first. */
export function useWrappedYears() {
  const { session } = useAuthedSession()
  const request = useLumioFetch()
  return useQuery({
    queryKey: ['wrapped', session.userId, 'years'],
    // No years yet is asked again every time (the year's Wrapped comes out on a day, mid-session).
    staleTime: (query) => (query.state.data?.length ? 10 * 60_000 : 0),
    queryFn: async () => {
      const response = await request(`/me/wrapped?tz=${encodeURIComponent(timeZone())}`)
      if (!response.ok) throw new Error('Lumio server unavailable')
      return ((await response.json()) as { years: number[] }).years
    },
  })
}

/** A year's Wrapped; null when nothing was played then. */
export function useWrapped(year: number) {
  const { session } = useAuthedSession()
  const request = useLumioFetch()
  return useQuery({
    queryKey: ['wrapped', session.userId, year],
    // "Nothing" (or "not yet") is asked again every time.
    staleTime: (query) => (query.state.data ? 10 * 60_000 : 0),
    retry: false,
    queryFn: async () => {
      const response = await request(`/me/wrapped/${year}?tz=${encodeURIComponent(timeZone())}`)
      if (response.status === 404 || response.status === 403) return null
      if (!response.ok) throw new Error('Lumio server unavailable')
      return complete((await response.json()) as Partial<Wrapped>)
    },
  })
}

/**
 * A cover from Spotify for a song imported from there that the library doesn't have (Spotify's public oEmbed, which
 * needs no account). Only for the extended history's songs (they carry Spotify's id).
 */
export function useSpotifyCover(key: string | null | undefined) {
  const id = key?.match(/^spotify:track:([A-Za-z0-9]{22})$/)?.[1]
  return useQuery({
    queryKey: ['spotify-cover', id],
    enabled: !!id,
    staleTime: Infinity,
    gcTime: 60 * 60_000,
    retry: false,
    queryFn: async () => {
      const response = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${id}`)}`)
      if (!response.ok) return null
      return ((await response.json()) as { thumbnail_url?: string }).thumbnail_url ?? null
    },
  }).data ?? undefined
}

/**
 * A Wrapped as this version of the app expects it, from a server that may be older (an app updated before its
 * server): what it doesn't send yet is empty, and the slides that need it are left out.
 */
function complete(data: Partial<Wrapped>): Wrapped {
  const noMonths = () => Array<number>(12).fill(0)
  const track = <T extends WrappedTrack | null | undefined>(value: T): T => (value ? { ...value, months: value.months?.length === 12 ? value.months : noMonths() } : value)
  return {
    year: data.year ?? 0,
    minutes: data.minutes ?? 0,
    plays: data.plays ?? 0,
    tracks: data.tracks ?? 0,
    artists: data.artists ?? 0,
    previousMinutes: data.previousMinutes ?? null,
    topArtists: (data.topArtists ?? []).map((artist) => ({ ...artist, peakMonth: artist.peakMonth ?? 0, months: artist.months ?? noMonths(), tracks: artist.tracks ?? 0 })),
    topTracks: (data.topTracks ?? []).map(track),
    playlistKeys: data.playlistKeys ?? [],
    topAlbums: (data.topAlbums ?? []).map((album) => ({ ...album, sampleKey: album.sampleKey ?? album.key, plays: album.plays ?? 0, months: album.months ?? noMonths(), tracks: album.tracks ?? 0 })),
    topPodcasts: data.topPodcasts ?? [],
    podcastMinutes: data.podcastMinutes ?? (data.topPodcasts ?? []).reduce((sum, podcast) => sum + podcast.minutes, 0),
    topSpoken: data.topSpoken ?? [],
    spokenMinutes: data.spokenMinutes ?? 0,
    months: data.months ?? Array<number>(12).fill(0),
    hours: data.hours ?? Array<number>(24).fill(0),
    weekdays: data.weekdays ?? Array<number>(7).fill(0),
    topDay: data.topDay ?? null,
    firstTrack: track(data.firstTrack) ?? null,
    onRepeat: track(data.onRepeat) ?? null,
    newArtists: data.newArtists ?? { count: 0, top: null },
    sources: data.sources ?? {},
    daily: data.daily ?? [],
    activeDays: data.activeDays ?? 0,
    streak: data.streak ?? null,
    lateNight: data.lateNight ?? 0,
    repeatShare: data.repeatShare ?? 0,
    comfort: track(data.comfort) ?? null,
  }
}

/** Whether a library id (not an imported service's key, nor an album known only by name). */
export const inLibrary = (key: string | null | undefined): key is string => !!key && !key.startsWith('spotify:') && !key.startsWith('name:')
