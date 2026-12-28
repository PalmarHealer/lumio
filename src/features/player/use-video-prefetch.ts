import { ItemFields, type BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'
import { getShowApi } from '@jellyfin/sdk/lib/utils/api/show-api'
import { useEffect } from 'react'
import { useAuthedSession } from '@/features/auth/session'
import { useLocalSettings } from '@/features/settings/local-settings'
import { downloadsWaitForWifi } from '@/lib/network'
import { downloadVideo, videoCacheAvailable, roomForVideos } from './video-cache'

const MBIT = 1_000_000
const GB = 1024 * 1024 * 1024
/** For the original quality when a file's bitrate isn't known: high enough that nothing is lost. */
const ORIGINAL_BITRATE_UNKNOWN = 40_000_000

/**
 * While an episode plays, its next episodes (as many as set) are downloaded into the video cache one after another
 * (with the audio track in the language being watched),
 * so they start at once and play offline. Starts once the episode is under way, to leave the start its bandwidth.
 */
export function useVideoPrefetch(item: BaseItemDto | undefined, active: boolean, audioLanguage?: string | null) {
  const { api, session } = useAuthedSession()
  const { settings } = useLocalSettings()
  const count = settings.videoPrefetch
  const seriesId = item?.Type === 'Episode' ? item.SeriesId : undefined
  const itemId = item?.Id

  useEffect(() => {
    if (!active || !count || !seriesId || !itemId || !videoCacheAvailable || downloadsWaitForWifi()) return
    let cancelled = false
    void (async () => {
      const episodes =
        (
          await getShowApi(api)
            .getEpisodes({ seriesId, userId: session.userId, startItemId: itemId, limit: count + 1, fields: [ItemFields.MediaSources, ItemFields.MediaStreams] })
            .catch(() => null)
        )?.data.Items ?? []
      for (const episode of episodes.filter((entry) => entry.Id !== itemId).slice(0, count)) {
        if (cancelled) return
        // 0: the original quality (the file as it is where the browser plays it, else converted at its own bitrate).
        const original = !settings.videoBitrateMbit
        // An episode bigger than the room left (little space on the device) streams instead of being stored ahead.
        const room = await roomForVideos(settings.videoCacheGb * GB)
        if (original && (episode.MediaSources?.[0]?.Size ?? 0) > room) continue
        await downloadVideo(api, session, episode, {
          maxBytes: room,
          bitrate: original ? episode.MediaSources?.[0]?.Bitrate || ORIGINAL_BITRATE_UNKNOWN : settings.videoBitrateMbit * MBIT,
          original,
          originalQuality: original,
          audioLanguage,
        })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [active, count, seriesId, itemId, api, session, settings.videoCacheGb, settings.videoBitrateMbit, audioLanguage])
}
