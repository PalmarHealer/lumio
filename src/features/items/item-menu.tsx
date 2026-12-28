import { ContextMenu } from '@base-ui/react/context-menu'
import { MediaType, type BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'
import { IconBookmark, IconBookmarkOff, IconEye, IconEyeCheck, IconPlus, IconTrash } from '@tabler/icons-react'
import { useState, type ReactElement } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { usePlaylistActions } from '@/features/listen/playlists'
import { useMessages } from '@/lib/i18n'
import { useSetFavorite, useSetPlayed } from './queries'
import { PLAYLIST_TYPES, useEditableVideoPlaylists, videoPlaylistMessages } from './video-playlists'

/** The playlist a card stands in, when it may be taken out of it there. */
export interface PlaylistEntry {
  playlistId: string
  entryId: string
}

/**
 * Right-click (long press on touch) on a Watch card: add it to a playlist (or a new one), take it out of the playlist
 * it stands in, the watchlist and watched marks. Other cards (music, people) keep the browser's menu.
 */
export function ItemContextMenu({ item, entry, children }: { item: BaseItemDto; entry?: PlaylistEntry; children: ReactElement }) {
  if (!PLAYLIST_TYPES.has(item.Type ?? '')) return children
  return <Menu item={item} entry={entry}>{children}</Menu>
}

function Menu({ item, entry, children }: { item: BaseItemDto; entry?: PlaylistEntry; children: ReactElement }) {
  const t = useMessages(videoPlaylistMessages)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  // Loaded once the menu is first opened.
  const [wanted, setWanted] = useState(false)
  const playlists = useEditableVideoPlaylists(wanted)
  const actions = usePlaylistActions()
  const favorite = useSetFavorite(item.Id!)
  const played = useSetPlayed(item.Id!)
  const saved = !!item.UserData?.IsFavorite
  const watched = !!item.UserData?.Played
  const failed = () => toast.error(t.failed)

  const addTo = (playlist: BaseItemDto) =>
    actions.add.mutate({ playlistId: playlist.Id!, ids: [item.Id!], name: t.addedTo(playlist.Name ?? '') }, { onError: failed })
  const createWith = async () => {
    try {
      const id = await actions.create.mutateAsync({ name: t.newPlaylistName((playlists.data?.length ?? 0) + 1), ids: [item.Id!], mediaType: MediaType.Video })
      void navigate(`/item/${id}`)
    } catch {
      failed()
    }
  }

  return (
    <ContextMenu.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setWanted(true)
      }}
    >
      <ContextMenu.Trigger render={children} />
      <DropdownMenuContent className="w-60" onClick={(event) => event.stopPropagation()}>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <IconPlus /> {t.addToPlaylist}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 w-56 overflow-y-auto">
            <DropdownMenuItem onClick={() => void createWith()}>
              <IconPlus /> {t.newPlaylist}
            </DropdownMenuItem>
            {!!playlists.data?.length && <DropdownMenuSeparator />}
            {playlists.data?.map((playlist) => (
              <DropdownMenuItem key={playlist.Id} onClick={() => addTo(playlist)}>
                <span className="truncate">{playlist.Name}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {entry && (
          <DropdownMenuItem
            onClick={() =>
              actions.remove.mutate({ playlistId: entry.playlistId, entryIds: [entry.entryId] }, { onSuccess: () => toast.success(t.removed), onError: failed })
            }
          >
            <IconTrash /> {t.removeFromPlaylist}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {item.Type !== 'Episode' && item.Type !== 'Season' && (
          <DropdownMenuItem onClick={() => favorite.mutate(!saved)}>
            {saved ? <IconBookmarkOff /> : <IconBookmark />} {saved ? t.watchlistRemove : t.watchlistAdd}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => played.mutate(!watched)}>
          {watched ? <IconEye /> : <IconEyeCheck />} {watched ? t.markUnwatched : t.markWatched}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </ContextMenu.Root>
  )
}
