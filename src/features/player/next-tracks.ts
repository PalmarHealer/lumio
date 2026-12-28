import type { MediaStream } from '@jellyfin/sdk/lib/generated-client/models'

/**
 * The audio and subtitle choice carried from one episode to the next (as Jellyfin's own client does): by language,
 * since the track numbers differ from file to file. Subtitles: `null` means they were off.
 */
export interface CarriedTracks {
  audio?: { language?: string; title?: string; channels?: number }
  subtitle?: { language?: string; forced: boolean; title?: string } | null
}

const languageKey = (value: string | null | undefined) => value?.trim().toLowerCase() || undefined

/** What is chosen now, to carry on (only what Jellyfin's "remember" settings allow). */
export function carryTracks(
  streams: MediaStream[],
  audioIndex: number | null | undefined,
  subtitleIndex: number | null | undefined,
  remember: { audio: boolean; subtitles: boolean },
): CarriedTracks {
  const carried: CarriedTracks = {}
  const audio = streams.find((stream) => stream.Type === 'Audio' && stream.Index === audioIndex)
  if (remember.audio && audio) carried.audio = { language: languageKey(audio.Language), title: audio.Title ?? undefined, channels: audio.Channels ?? undefined }
  if (remember.subtitles) {
    const subtitle = subtitleIndex != null && subtitleIndex >= 0 ? streams.find((stream) => stream.Type === 'Subtitle' && stream.Index === subtitleIndex) : undefined
    carried.subtitle = subtitle ? { language: languageKey(subtitle.Language), forced: !!subtitle.IsForced, title: subtitle.Title ?? undefined } : null
  }
  return carried
}

/**
 * The next episode's tracks matching what was carried: the same language (among those, the same title, then the same
 * channel count, then the file's default). Nothing that matches leaves the choice to the server's language settings.
 */
export function matchTracks(carried: CarriedTracks | undefined, streams: MediaStream[] | null | undefined): { audio?: number; subtitle?: number } {
  if (!carried || !streams?.length) return {}
  const result: { audio?: number; subtitle?: number } = {}
  const best = (candidates: MediaStream[], title: string | undefined, extra: (stream: MediaStream) => number) =>
    candidates
      .map((stream) => ({ stream, score: (title && stream.Title === title ? 4 : 0) + extra(stream) + (stream.IsDefault ? 1 : 0) }))
      .sort((a, b) => b.score - a.score)[0]?.stream.Index ?? undefined
  if (carried.audio?.language) {
    const audios = streams.filter((stream) => stream.Type === 'Audio' && languageKey(stream.Language) === carried.audio!.language)
    result.audio = best(audios, carried.audio.title, (stream) => (stream.Channels === carried.audio!.channels ? 2 : 0))
  }
  if (carried.subtitle === null) result.subtitle = -1
  else if (carried.subtitle?.language) {
    const subtitles = streams.filter((stream) => stream.Type === 'Subtitle' && languageKey(stream.Language) === carried.subtitle!.language)
    result.subtitle = best(subtitles, carried.subtitle.title, (stream) => (!!stream.IsForced === carried.subtitle!.forced ? 2 : 0))
  }
  return result
}
