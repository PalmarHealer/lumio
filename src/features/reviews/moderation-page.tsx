import { IconEye, IconEyeOff, IconHighlight, IconSearch, IconTrash } from '@tabler/icons-react'
import { useDeferredValue, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Link } from '@/components/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useIsAdmin } from '@/features/admin/use-admin-config'
import { ProfileAvatar } from '@/features/listen/profile-page'
import { Section, SettingsPage } from '@/features/settings/fields'
import { useRelativeTime } from '@/features/social/social-ui'
import { useMessages } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { moderationMessages, reviewMessages } from './messages'
import { ReviewText, Score } from './review-ui'
import { reviewHref, useModerate, useModerationReviews, type ModerationFilter, type Review } from './reviews'
import { profileHref } from '@/lib/app-mode'

/**
 * Moderating reviews (administrators). Only ever taking away: blacking out stretches of the author's own text (the
 * server reads the words from the text, see server/src/reviews.ts), hiding a review, or deleting it.
 */
export function ReviewModerationPage() {
  const t = useMessages(moderationMessages)
  const isAdmin = useIsAdmin()
  const [term, setTerm] = useState('')
  const [filter, setFilter] = useState<ModerationFilter>('all')
  const search = useDeferredValue(term.trim())
  const pages = useModerationReviews(search, filter)
  const [redacting, setRedacting] = useState<Review | null>(null)
  if (!isAdmin) {
    return (
      <SettingsPage title={t.title}>
        <p className="text-sm text-muted-foreground">{t.adminOnly}</p>
      </SettingsPage>
    )
  }
  const rows = pages.data?.pages.flatMap((page) => page.rows) ?? []
  const total = pages.data?.pages[0]?.total
  return (
    <SettingsPage title={t.title} description={t.description}>
      <Section title={t.list}>
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="relative min-w-48 flex-1">
            <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={term} onChange={(event) => setTerm(event.target.value)} placeholder={t.search} aria-label={t.search} className="pl-8" />
          </div>
          {(['all', 'moderated', 'hidden'] as const).map((value) => (
            <Button key={value} size="sm" variant={filter === value ? 'default' : 'outline'} onClick={() => setFilter(value)}>
              {value === 'all' ? t.filterAll : value === 'moderated' ? t.filterModerated : t.filterHidden}
            </Button>
          ))}
          {total !== undefined && <span className="text-sm text-muted-foreground">{t.count(total)}</span>}
        </div>
        <div className="divide-y">
          {pages.isError && <p className="p-3 text-sm text-muted-foreground">{t.failed}</p>}
          {pages.data && !rows.length && <p className="p-3 text-sm text-muted-foreground">{t.empty}</p>}
          {rows.map((review) => (
            <ModerationRow key={review.id} review={review} onRedact={() => setRedacting(review)} />
          ))}
        </div>
        {pages.hasNextPage && (
          <div className="border-t p-3">
            <Button variant="outline" size="sm" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()}>
              {t.loadMore}
            </Button>
          </div>
        )}
      </Section>
      {redacting && <RedactDialog review={redacting} onClose={() => setRedacting(null)} />}
    </SettingsPage>
  )
}

function ModerationRow({ review, onRedact }: { review: Review; onRedact: () => void }) {
  const t = useMessages(moderationMessages)
  const r = useMessages(reviewMessages)
  const when = useRelativeTime(review.updated)
  const { hide, remove } = useModerate()
  const [confirming, setConfirming] = useState(false)
  const failed = () => toast.error(t.failed)
  return (
    <div className={cn('space-y-2 p-3', review.removed && 'opacity-70')}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <ProfileAvatar userId={review.user.id} name={review.user.name} tag={review.user.imageTag} className="size-6 text-[0.6rem]" />
        <Link to={profileHref(review.user.id)} className="font-medium hover:underline">
          {review.user.name}
        </Link>
        <span className="text-muted-foreground">·</span>
        <Link to={reviewHref(review)} className="truncate hover:underline">
          {review.title}
          {review.year && <span className="text-muted-foreground"> ({review.year})</span>}
        </Link>
        {review.rating !== null && <Score value={review.rating} />}
        <span className="text-xs text-muted-foreground">{when}</span>
        {review.removed && <Badge variant="destructive">{r.hiddenBadge}</Badge>}
        {review.redacted.length > 0 && <Badge variant="destructive">{r.moderatedBadge}</Badge>}
      </div>
      <ReviewText review={review} full />
      {!!review.dormant?.length && <p className="text-xs text-muted-foreground">{r.dormantOwn(review.dormant.map((word) => `„${word}“`).join(', '))}</p>}
      <div className="flex flex-wrap gap-2">
        {(review.text || !!review.dormant?.length) && (
          <Button size="sm" variant="outline" onClick={onRedact}>
            <IconHighlight /> {t.redact}
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={hide.isPending} onClick={() => hide.mutate({ id: review.id, hidden: !review.removed }, { onError: failed })}>
          {review.removed ? <IconEye /> : <IconEyeOff />} {review.removed ? t.show : t.hide}
        </Button>
        {confirming ? (
          <Button size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(review.id, { onError: failed })}>
            <IconTrash /> {t.deleteConfirm}
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setConfirming(true)}>
            <IconTrash /> {t.delete}
          </Button>
        )}
      </div>
    </div>
  )
}

type Range = { start: number; end: number }

function merge(ranges: Range[]) {
  const sorted = [...ranges].sort((a, b) => a.start - b.start)
  const result: Range[] = []
  for (const range of sorted) {
    const last = result[result.length - 1]
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end)
    else result.push({ ...range })
  }
  return result
}

/**
 * Blacking out parts of a review: the administrator selects stretches of the text; only their positions go to the
 * server, which takes the words from the text itself.
 */
function RedactDialog({ review, onClose }: { review: Review; onClose: () => void }) {
  const t = useMessages(moderationMessages)
  const { redact } = useModerate()
  const [ranges, setRanges] = useState<Range[]>(review.redacted)
  const [dormant, setDormant] = useState<string[]>(review.dormant ?? [])
  const textRef = useRef<HTMLDivElement>(null)

  /** Where in the text a point of the selection lies (the text is drawn as spans that know their start). */
  // Where a selection's end lies in the text: the length of the text up to it (also when the end sits on an element,
  // e.g. after a triple click). The pieces hold the text exactly, so that is its position.
  const offsetOf = (node: Node, offset: number) => {
    const text = textRef.current
    if (!text || !text.contains(node)) return null
    const before = document.createRange()
    before.setStart(text, 0)
    before.setEnd(node, offset)
    return Math.min(before.toString().length, review.text.length)
  }
  const addSelection = () => {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || !selection.rangeCount) return
    const range = selection.getRangeAt(0)
    const start = offsetOf(range.startContainer, range.startOffset)
    const end = offsetOf(range.endContainer, range.endOffset)
    if (start === null || end === null || end <= start) return
    setRanges((current) => merge([...current, { start, end }]))
    selection.removeAllRanges()
  }

  // The text in pieces: plain and blacked out, each knowing where it starts.
  const pieces: Array<Range & { redacted: boolean }> = []
  let at = 0
  for (const range of merge(ranges)) {
    if (range.start > at) pieces.push({ start: at, end: range.start, redacted: false })
    pieces.push({ ...range, redacted: true })
    at = range.end
  }
  if (at < review.text.length) pieces.push({ start: at, end: review.text.length, redacted: false })

  const save = () =>
    redact.mutate(
      { id: review.id, ranges, dormant, updated: review.updated },
      {
        onSuccess: onClose,
        onError: (error) => toast.error(error.message.includes('409') ? t.changedMeanwhile : t.failed),
      },
    )
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t.redactTitle}</DialogTitle>
          <DialogDescription>{t.redactHint}</DialogDescription>
        </DialogHeader>
        <div ref={textRef} className="max-h-[45svh] overflow-y-auto whitespace-pre-line break-words rounded-md border bg-muted/30 p-3 text-sm leading-relaxed">
          {pieces.map((piece) =>
            piece.redacted ? (
              <button
                key={piece.start}
                type="button"
                data-start={piece.start}
                title={t.unredact}
                onClick={() => setRanges((current) => current.filter((range) => range.end <= piece.start || range.start >= piece.end))}
                className="rounded-sm bg-destructive/20 text-destructive line-through decoration-2 hover:bg-destructive/30"
              >
                {review.text.slice(piece.start, piece.end)}
              </button>
            ) : (
              <span key={piece.start} data-start={piece.start}>
                {review.text.slice(piece.start, piece.end)}
              </span>
            ),
          )}
        </div>
        <Button variant="outline" className="w-fit" onMouseDown={(event) => event.preventDefault()} onClick={addSelection}>
          <IconHighlight /> {t.redactSelection}
        </Button>
        {!!review.dormant?.length && (
          <div className="space-y-2 text-sm">
            <p className="text-muted-foreground">{t.dormant}</p>
            <ul className="flex flex-wrap gap-2">
              {review.dormant.map((word) => {
                const kept = dormant.includes(word)
                return (
                  <li key={word}>
                    <Button
                      size="sm"
                      variant={kept ? 'secondary' : 'ghost'}
                      aria-pressed={kept}
                      onClick={() => setDormant((current) => (kept ? current.filter((entry) => entry !== word) : [...current, word]))}
                    >
                      <span className={cn(!kept && 'line-through')}>„{word}“</span> · {kept ? t.keepDormant : t.dropDormant}
                    </Button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button disabled={redact.isPending} onClick={save}>
            {t.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
