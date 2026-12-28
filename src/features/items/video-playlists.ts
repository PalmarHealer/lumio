import type { Api } from '@jellyfin/sdk'
import { BaseItemKind, ItemFields, ItemSortBy, MediaType, type BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api'
import { getPlaylistApi } from '@jellyfin/sdk/lib/utils/api/playlist-api'
import { useQuery } from '@tanstack/react-query'
import { useAuthedSession } from '@/features/auth/session'
import { defineMessages } from '@/lib/i18n'

/** A playlist with who may see and change it. */
export interface PlaylistAccess {
  isPublic: boolean
  /** The user's own, or shared with them: they may add and remove entries. */
  canEdit: boolean
  /** Theirs or shared with them, or private (then it can only be theirs): listed in their Playlists. */
  listed: boolean
}

/**
 * Jellyfin doesn't tell who owns a playlist. Lumio enters the creator among its users (see usePlaylistActions), a
 * private playlist can only be the user's own, and "may delete" means "is theirs". (Administrators may delete every
 * playlist, so they also see others' public ones made outside Lumio.)
 */
export async function playlistAccess(api: Api, userId: string, playlist: BaseItemDto): Promise<PlaylistAccess> {
  const info = await getPlaylistApi(api)
    .getPlaylist({ playlistId: playlist.Id! })
    .then((response) => response.data)
    .catch(() => null)
  const isPublic = !!info?.OpenAccess
  const share = info?.Shares?.find((entry) => entry.UserId === userId)
  const own = !!share || !isPublic || playlist.CanDelete === true
  return { isPublic, canEdit: own && (share ? share.CanEdit !== false : true), listed: own }
}

/** One playlist's access (its page). */
export function usePlaylistAccessInfo(playlist: BaseItemDto | undefined) {
  const { api, session } = useAuthedSession()
  return useQuery({
    queryKey: ['video-playlists', 'access', session.userId, playlist?.Id],
    enabled: playlist?.Type === 'Playlist',
    queryFn: () => playlistAccess(api, session.userId, playlist!),
  })
}

/** Video playlists the user may add to (their own and shared ones), for "Add to playlist". */
export function useEditableVideoPlaylists(enabled: boolean) {
  const { api, session } = useAuthedSession()
  return useQuery({
    queryKey: ['video-playlists', 'editable', session.userId],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const playlists =
        (
          await getLibraryApi(api).getItems({
            userId: session.userId,
            recursive: true,
            includeItemTypes: [BaseItemKind.Playlist],
            mediaTypes: [MediaType.Video],
            sortBy: [ItemSortBy.SortName],
            fields: [ItemFields.CanDelete],
          })
        ).data.Items ?? []
      const access = await Promise.all(playlists.map((playlist) => playlistAccess(api, session.userId, playlist)))
      return playlists.filter((_, index) => access[index]!.canEdit)
    },
  })
}

/** What can go into a video playlist (Jellyfin adds a series' or season's episodes). */
export const PLAYLIST_TYPES = new Set(['Movie', 'Episode', 'Series', 'Season', 'Video', 'MusicVideo'])

export const videoPlaylistMessages = defineMessages({
  de: {
    addToPlaylist: 'Zur Playlist hinzufügen',
    newPlaylist: 'Neue Playlist',
    newPlaylistName: (n: number) => `Meine Watch-Playlist Nr. ${n}`,
    addedTo: (name: string) => `Zu „${name}“ hinzugefügt`,
    removeFromPlaylist: 'Aus dieser Playlist entfernen',
    removed: 'Aus der Playlist entfernt',
    edit: 'Bearbeiten',
    makePublic: 'Öffentlich machen',
    makePrivate: 'Privat machen',
    publicHint: 'Öffentlich: alle auf dem Server können sie über den Link öffnen.',
    privateHint: 'Privat: nur du siehst sie.',
    delete: 'Löschen',
    deleteConfirm: (name: string) => `„${name}“ löschen? Das lässt sich nicht rückgängig machen.`,
    deleted: 'Playlist gelöscht',
    watchlistAdd: 'Auf die Watchlist',
    watchlistRemove: 'Von der Watchlist nehmen',
    markWatched: 'Als gesehen markieren',
    markUnwatched: 'Als ungesehen markieren',
    failed: 'Das hat nicht geklappt.',
  },
  en: {
    addToPlaylist: 'Add to playlist',
    newPlaylist: 'New playlist',
    newPlaylistName: (n: number) => `My Watch playlist #${n}`,
    addedTo: (name: string) => `Added to “${name}”`,
    removeFromPlaylist: 'Remove from this playlist',
    removed: 'Removed from the playlist',
    edit: 'Edit',
    makePublic: 'Make public',
    makePrivate: 'Make private',
    publicHint: 'Public: everyone on the server can open it by its link.',
    privateHint: 'Private: only you see it.',
    delete: 'Delete',
    deleteConfirm: (name: string) => `Delete “${name}”? This can't be undone.`,
    deleted: 'Playlist deleted',
    watchlistAdd: 'Add to watchlist',
    watchlistRemove: 'Remove from watchlist',
    markWatched: 'Mark as watched',
    markUnwatched: 'Mark as unwatched',
    failed: "That didn't work.",
  },
})
