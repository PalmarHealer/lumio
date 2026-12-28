import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'
import { IconEdit, IconLock, IconTrash, IconWorld } from '@tabler/icons-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PlaylistDetailsDialog } from '@/features/listen/playlist-details-dialog'
import { usePlaylistActions } from '@/features/listen/playlists'
import { useMessages } from '@/lib/i18n'
import { videoPlaylistMessages } from './video-playlists'

/**
 * A video playlist's own controls for whoever may change it: edit name and description, public or private (private by
 * default, public ones others can open by their link), delete.
 */
export function PlaylistOwnerBar({ playlist, entries, isPublic }: { playlist: BaseItemDto; entries: BaseItemDto[]; isPublic: boolean }) {
  const t = useMessages(videoPlaylistMessages)
  const navigate = useNavigate()
  const actions = usePlaylistActions()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const id = playlist.Id!
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
        <IconEdit /> {t.edit}
      </Button>
      <Button
        size="sm"
        variant="outline"
        title={isPublic ? t.publicHint : t.privateHint}
        disabled={actions.update.isPending}
        onClick={() => actions.update.mutate({ playlistId: id, isPublic: !isPublic }, { onError: () => toast.error(t.failed) })}
      >
        {isPublic ? <IconLock /> : <IconWorld />} {isPublic ? t.makePrivate : t.makePublic}
      </Button>
      <Button size="sm" variant="outline" onClick={() => setDeleting(true)}>
        <IconTrash /> {t.delete}
      </Button>
      <span className="text-xs text-muted-foreground">{isPublic ? t.publicHint : t.privateHint}</span>

      <PlaylistDetailsDialog playlist={playlist} tracks={entries} isPublic={isPublic} open={editing} onOpenChange={setEditing} />
      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t.delete}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{t.deleteConfirm(playlist.Name ?? '')}</p>
          <DialogFooter>
            <Button
              variant="destructive"
              disabled={actions.destroy.isPending}
              onClick={() =>
                actions.destroy.mutate(id, {
                  onSuccess: () => {
                    setDeleting(false)
                    toast.success(t.deleted)
                    void navigate(-1)
                  },
                  onError: () => toast.error(t.failed),
                })
              }
            >
              {t.delete}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
