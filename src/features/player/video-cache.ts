import type { Api } from '@jellyfin/sdk'
import type { BaseItemDto, MediaStream } from '@jellyfin/sdk/lib/generated-client/models'
import { useSyncExternalStore } from 'react'
import { jellyfin } from '@/lib/jellyfin'
import { languageKey } from '@/lib/track-labels'

/**
 * Episodes kept in the browser ahead of watching. Unlike songs, films and episodes are rarely watched twice, so the
 * approach differs: while a series plays, its next episodes are downloaded (as one MP4 each, at a bitrate set in the
 * settings, with their text subtitles), they then start instantly and play offline, and once watched to the end they
 * are deleted again. Anything older than a week goes too, as does whatever doesn't fit the space allowed.
 * Downloads (see video-downloads) keep their files here too, pinned: never trimmed, expired or deleted when watched.
 *
 * The video files sit in the origin's private file system where the browser has it: a file there opens at once, also
 * when it is many gigabytes (Firefox copies a Cache Storage file whole before it can play, seconds per gigabyte).
 * Subtitles, and the videos of browsers without it, are in Cache Storage. Files stored there by older versions move
 * over once, in the background (or when one is played first).
 */
const CACHE_NAME = 'lumio-video-v1'
const INDEX_KEY = 'lumio.videoCache.index'
const MAX_AGE_MS = 7 * 24 * 60 * 60_000

export const videoCacheAvailable = typeof window !== 'undefined' && 'caches' in window

export interface CachedSubtitle {
  index: number
  language?: string
  title?: string
}

interface Entry {
  bytes: number
  added: number
  name: string
  /** The audio track in the file (the item's default) and the subtitles stored next to it. */
  audioIndex?: number
  subtitles: CachedSubtitle[]
  /** What the item's streams looked like, for the player's track menus. */
  streams: MediaStream[]
  /** Held by a download: stays until the download is removed. */
  pinned?: boolean
  /** The quality it was stored in: a bitrate (bit/s), or null for the original file (unset in older copies). */
  bitrate?: number | null
  /** Where the video file is: the private file system, else (unset) Cache Storage. */
  store?: 'file'
}

type Index = Record<string, Entry>

let index: Index = (() => {
  try {
    return JSON.parse(localStorage.getItem(INDEX_KEY) ?? '{}') as Index
  } catch {
    return {}
  }
})()
let stats = summarize()
const listeners = new Set<() => void>()
const inFlight = new Map<string, Promise<void>>()

/** The cache's part (downloads are counted on their own). */
function summarize() {
  const entries = Object.values(index).filter((entry) => !entry.pinned)
  return { count: entries.length, bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0) }
}

function saveIndex() {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(index))
  } catch {
    // Kept in memory for this visit.
  }
  stats = summarize()
  for (const listener of listeners) listener()
}

const fileKey = (itemId: string) => new Request(`https://lumio.cache/video/${itemId}`)

/** Whether the private file system can be written from the page (not in every browser yet). */
const filesAvailable =
  typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory && typeof FileSystemFileHandle !== 'undefined' && 'createWritable' in FileSystemFileHandle.prototype
let folder: Promise<FileSystemDirectoryHandle | null> | null = null
/** The folder of the video files, or null when the browser has none (or refuses it, e.g. in a private window). */
function videoFolder() {
  folder ??= filesAvailable
    ? navigator.storage
        .getDirectory()
        .then((root) => root.getDirectoryHandle('lumio-video', { create: true }))
        .catch(() => null)
    : Promise.resolve(null)
  return folder
}
const fileName = (itemId: string) => `${itemId}.mp4`

/** Writes a stream to a video file; nothing is kept when it breaks off. False when there is no file system. */
async function writeFile(itemId: string, body: ReadableStream<Uint8Array>) {
  const dir = await videoFolder()
  if (!dir) return false
  const handle = await dir.getFileHandle(fileName(itemId), { create: true })
  try {
    await body.pipeTo(await handle.createWritable())
  } catch (error) {
    await dir.removeEntry(fileName(itemId)).catch(() => undefined)
    throw error
  }
  return true
}

async function removeFile(itemId: string) {
  const dir = await videoFolder()
  await dir?.removeEntry(fileName(itemId)).catch(() => undefined)
}

const moving = new Map<string, Promise<void>>()
/** Moves a video stored in Cache Storage by an older version into the file system (once; kept where it is on failure). */
function moveToFile(itemId: string) {
  const running = moving.get(itemId)
  if (running) return running
  const job = (async () => {
    const entry = index[itemId]
    if (!entry || entry.store === 'file' || !filesAvailable) return
    try {
      const cache = await caches.open(CACHE_NAME)
      const response = await cache.match(fileKey(itemId))
      if (!response?.body) return
      if (!(await writeFile(itemId, response.body))) return
      // Deleted meanwhile: the copy goes too.
      const current = index[itemId]
      if (!current) {
        await removeFile(itemId)
        return
      }
      index[itemId] = { ...current, store: 'file' }
      saveIndex()
      await cache.delete(fileKey(itemId))
    } catch {
      // No room for a second copy, or refused: stays in Cache Storage and plays from there.
    } finally {
      moving.delete(itemId)
    }
  })()
  moving.set(itemId, job)
  return job
}

// Older copies move over in the background, one at a time, once the app has started.
if (filesAvailable && videoCacheAvailable && Object.values(index).some((entry) => entry.store !== 'file')) {
  window.setTimeout(() => {
    void (async () => {
      for (const itemId of Object.keys(index)) await moveToFile(itemId)
    })()
  }, 15_000)
}
const subtitleKey = (itemId: string, subtitle: number) => new Request(`https://lumio.cache/video/${itemId}/subtitle/${subtitle}`)

export function useVideoCacheStats() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => stats,
  )
}

export const isVideoCached = (itemId: string) => !!index[itemId]
export const isVideoPinned = (itemId: string) => !!index[itemId]?.pinned
export const pinnedVideoIds = () => Object.keys(index).filter((itemId) => index[itemId]!.pinned)
/** The audio track a stored copy has (its stream index and language), or undefined when there is none. */
export function storedAudio(itemId: string) {
  const entry = index[itemId]
  if (!entry) return undefined
  return { index: entry.audioIndex, language: entry.streams.find((stream) => stream.Type === 'Audio' && stream.Index === entry.audioIndex)?.Language ?? undefined }
}

/** The quality a stored copy is in: a bitrate, null for the original file, undefined when unknown or not stored. */
export const storedQuality = (itemId: string) => index[itemId]?.bitrate

/** A stored file's size (0 when there is none). */
export const videoBytes = (itemId: string) => index[itemId]?.bytes ?? 0

/** Pins a stored file for a download, or hands it back to the cache (`false`, the download was removed). */
export function pinVideo(itemId: string, pinned: boolean) {
  const entry = index[itemId]
  if (!entry || !!entry.pinned === pinned) return
  // Back in the cache it counts as new, so it isn't the first to go.
  index[itemId] = { ...entry, pinned: pinned || undefined, added: pinned ? entry.added : Date.now() }
  saveIndex()
}

/** Whether an item has a stored file (re-renders when that changes). */
export function useVideoStored(itemId: string | null | undefined) {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => !!itemId && !!index[itemId],
  )
}

/**
 * The room episodes stored ahead may take: the chosen limit, but never more than half of what the browser still lets
 * Lumio store (with what they take already), so a phone or a browser with little space isn't filled up by them.
 */
export async function roomForVideos(limit: number) {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined)
  if (!estimate?.quota) return limit
  const cached = Object.values(index).reduce((sum, entry) => sum + (entry.pinned ? 0 : entry.bytes), 0)
  const free = Math.max(0, estimate.quota - (estimate.usage ?? 0))
  return Math.min(limit, cached + free / 2)
}

/** What the player needs to play a stored copy: the file, the subtitles as object URLs, and the item's streams. */
export async function cachedVideo(itemId: string) {
  const entry = index[itemId]
  if (!videoCacheAvailable || !entry) return null
  try {
    // A copy from an older version moves over first: one streamed copy instead of reading it whole for every play.
    if (entry.store !== 'file') await moveToFile(itemId)
    const cache = await caches.open(CACHE_NAME)
    const file = await videoFile(itemId, cache)
    if (!file) {
      await forgetVideo(itemId)
      return null
    }
    const subtitleUrls: Record<number, string> = {}
    for (const subtitle of entry.subtitles) {
      const response = await cache.match(subtitleKey(itemId, subtitle.index))
      if (response) subtitleUrls[subtitle.index] = URL.createObjectURL(await response.blob())
    }
    return { url: URL.createObjectURL(file), subtitleUrls, audioIndex: entry.audioIndex, streams: entry.streams }
  } catch {
    return null
  }
}

/** The stored video as a file (from the file system: opened at once, read as it plays). */
async function videoFile(itemId: string, cache: Cache): Promise<Blob | null> {
  if (index[itemId]?.store === 'file') {
    const dir = await videoFolder()
    return (await dir?.getFileHandle(fileName(itemId)).then((handle) => handle.getFile()).catch(() => null)) ?? null
  }
  const response = await cache.match(fileKey(itemId))
  return response ? response.blob() : null
}

export interface VideoCacheSettings {
  maxBytes: number
  /** Download bitrate in bit/s. */
  bitrate: number
  /** For a download: kept for good (and not counted against the cache's space). */
  pinned?: boolean
  /** A file the browser plays as it is (MP4 with H.264 and AAC or MP3) is downloaded unchanged, in its original quality. */
  original?: boolean
  /** Converted in the original quality (at the file's own bitrate): noted as the original, not as a bitrate. */
  originalQuality?: boolean
  /** The language of the audio track to keep (a file's code, e.g. "ger"); the file's default when unset or missing. */
  audioLanguage?: string | null
  /** Told the bytes received so far while it downloads (and how many there will be, when the server says). */
  onProgress?: (bytes: number, total?: number) => void
  /** Stops the download (a download removed while it comes in). */
  signal?: AbortSignal
}

/**
 * Downloads an episode (video, audio and text subtitles) unless it's stored already. The server converts it to an
 * MP4 the browser plays as a file (H.264 and AAC, copied as they are where the source already is). Saved as it
 * arrives, so a long download never sits in memory whole.
 */
export function downloadVideo(api: Api, session: { userId: string; accessToken: string }, item: BaseItemDto, settings: VideoCacheSettings): Promise<void> {
  const itemId = item.Id
  if (!videoCacheAvailable || !itemId) return Promise.resolve()
  // Stored ahead already: a download just keeps that copy (when it has the language asked for).
  const existing = index[itemId]
  if (existing) {
    const language = existing.streams.find((stream) => stream.Type === 'Audio' && stream.Index === existing.audioIndex)?.Language
    const fits = !settings.audioLanguage || languageKey(language) === languageKey(settings.audioLanguage)
    if (fits || existing.pinned) {
      if (settings.pinned) pinVideo(itemId, true)
      return Promise.resolve()
    }
    // Another language than wanted, only stored ahead: replaced by the download.
    return forgetVideo(itemId).then(() => downloadVideo(api, session, item, settings))
  }
  const running = inFlight.get(itemId)
  if (running) return running
  const job = (async () => {
    try {
      const source = item.MediaSources?.[0]
      const streams = (source?.MediaStreams ?? item.MediaStreams ?? []).filter((stream) => stream.Type === 'Audio' || stream.Type === 'Subtitle' || stream.Type === 'Video')
      // The audio track: the language asked for, else the file's default, else its first.
      const audios = streams.filter((stream) => stream.Type === 'Audio')
      const wanted = settings.audioLanguage ? audios.find((stream) => languageKey(stream.Language) === languageKey(settings.audioLanguage)) : undefined
      const chosen = wanted ?? audios.find((stream) => stream.Index === source?.DefaultAudioStreamIndex) ?? audios[0]
      // The original file plays its first audio track (browsers can't switch between the tracks of a file): as it is
      // only when that is the one wanted, else repackaged with that track.
      const asIs = settings.original && playsAsIs(source) && (!chosen || chosen === audios[0])
      const audioIndex = chosen?.Index ?? undefined
      const params = new URLSearchParams({
        container: 'mp4',
        videoCodec: 'h264',
        audioCodec: 'aac',
        maxAudioChannels: '2',
        videoBitRate: String(settings.bitrate),
        audioBitRate: '192000',
        ...(audioIndex != null ? { audioStreamIndex: String(audioIndex) } : {}),
        subtitleMethod: 'External',
        mediaSourceId: source?.Id ?? itemId,
        deviceId: jellyfin.deviceInfo.id,
        playSessionId: crypto.randomUUID(),
        ApiKey: session.accessToken,
      })
      // Unchanged: the file itself, as fast as the network allows. Otherwise converted by the server, about as fast as
      // it plays.
      const url = asIs
        ? `${api.basePath}/Videos/${itemId}/stream?${new URLSearchParams({ static: 'true', mediaSourceId: source?.Id ?? itemId, ApiKey: session.accessToken })}`
        : `${api.basePath}/Videos/${itemId}/stream.mp4?${params}`
      const response = await fetch(url, { priority: 'low', signal: settings.signal } as RequestInit)
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
      const total = Number(response.headers.get('content-length')) || undefined
      // Counted on the way into the cache.
      let bytes = 0
      const counted = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength
            settings.onProgress?.(bytes, total)
            controller.enqueue(chunk)
          },
        }),
      )
      const cache = await caches.open(CACHE_NAME)
      const inFile = await writeFile(itemId, counted)
      if (!inFile) await cache.put(fileKey(itemId), new Response(counted, { headers: { 'Content-Type': 'video/mp4' } }))

      // Text subtitles as WebVTT files next to it (image-based ones can't be converted).
      const subtitles: CachedSubtitle[] = []
      for (const stream of streams) {
        if (stream.Type !== 'Subtitle' || stream.Index == null || !stream.IsTextSubtitleStream) continue
        const url = `${api.basePath}/Videos/${itemId}/${source?.Id ?? itemId}/Subtitles/${stream.Index}/0/Stream.vtt?ApiKey=${session.accessToken}`
        const vtt = await fetch(url).catch(() => null)
        if (!vtt?.ok) continue
        const blob = await vtt.blob()
        bytes += blob.size
        await cache.put(subtitleKey(itemId, stream.Index), new Response(blob, { headers: { 'Content-Type': 'text/vtt' } }))
        subtitles.push({ index: stream.Index, language: stream.Language ?? undefined, title: stream.DisplayTitle ?? undefined })
      }

      index[itemId] = { bytes, added: Date.now(), name: item.Name ?? '', audioIndex: audioIndex ?? undefined, subtitles, streams, pinned: settings.pinned || undefined, bitrate: asIs || settings.originalQuality ? null : settings.bitrate, store: inFile ? 'file' : undefined }
      saveIndex()
      if (!settings.pinned) await trimVideos(settings.maxBytes, itemId)
    } catch (error) {
      // Offline, storage full or refused: the episode streams as usual (a download tries again later).
      await caches
        .open(CACHE_NAME)
        .then((cache) => cache.delete(fileKey(itemId)))
        .catch(() => undefined)
      await removeFile(itemId)
      if (settings.pinned) throw error
    } finally {
      inFlight.delete(itemId)
    }
  })()
  inFlight.set(itemId, job)
  return job
}

/** Whether the browser plays a file as it is: MP4 with H.264 video and AAC or MP3 as its first audio track. */
function playsAsIs(source: NonNullable<BaseItemDto['MediaSources']>[number] | undefined) {
  if (!source) return false
  const containers = (source.Container ?? '').toLowerCase().split(',')
  if (!containers.includes('mp4') && !containers.includes('m4v')) return false
  const streams = source.MediaStreams ?? []
  const video = streams.find((stream) => stream.Type === 'Video')
  const audio = streams.find((stream) => stream.Type === 'Audio')
  return video?.Codec?.toLowerCase() === 'h264' && (!audio || ['aac', 'mp3'].includes(audio.Codec?.toLowerCase() ?? ''))
}

/** Deletes an episode's stored copy (watched to the end, or making room). */
export async function forgetVideo(itemId: string) {
  const entry = index[itemId]
  delete index[itemId]
  saveIndex()
  if (!videoCacheAvailable) return
  await removeFile(itemId)
  const cache = await caches.open(CACHE_NAME)
  await cache.delete(fileKey(itemId))
  for (const subtitle of entry?.subtitles ?? []) await cache.delete(subtitleKey(itemId, subtitle.index))
}

/** Drops copies older than a week, then the oldest until everything fits (`keep` stays; downloads always do). */
export async function trimVideos(maxBytes: number, keep?: string) {
  if (!videoCacheAvailable) return
  for (const [itemId, entry] of Object.entries(index)) if (!entry.pinned && Date.now() - entry.added > MAX_AGE_MS && itemId !== keep) await forgetVideo(itemId)
  let total = summarize().bytes
  for (const [itemId, entry] of Object.entries(index).filter(([, entry]) => !entry.pinned).sort((a, b) => a[1].added - b[1].added)) {
    if (total <= maxBytes) break
    if (itemId === keep) continue
    await forgetVideo(itemId)
    total -= entry.bytes
  }
}

/** Empties the cache; downloads stay. */
export async function clearVideoCache() {
  for (const [itemId, entry] of Object.entries(index)) if (!entry.pinned) await forgetVideo(itemId).catch(() => undefined)
}
