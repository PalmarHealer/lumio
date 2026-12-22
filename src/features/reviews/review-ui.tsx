import { IconEyeOff, IconPencil, IconStar, IconStarFilled, IconStarHalfFilled, IconTrash, IconX } from '@tabler/icons-react'
import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Link } from '@/components/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAuthedSession } from '@/features/auth/session'
import { ProfileAvatar } from '@/features/listen/profile-page'
import { useRelativeTime } from '@/features/social/social-ui'
import { useMessages } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { reviewMessages } from './messages'
import { REVIEW_TEXT_LIMIT, reviewHref, reviewPoster, useDeleteReviews, useSaveReview, type Review, type ReviewTarget } from './reviews'

// ---- stars ----

/** A rating of 1–10 as five stars with halves. */
export function Stars({ value, className }: { value: number; className?: string }) {
  const t = useMessages(reviewMessages)
  return (
    <span role="img" aria-label={t.stars(value)} title={t.stars(value)} className={cn('inline-flex items-center gap-0.5 text-amber-400', className)}>
      {[1, 2, 3, 4, 5].map((star) => {
        const Icon = value >= star * 2 ? IconStarFilled : value === star * 2 - 1 ? IconStarHalfFilled : IconStar
        return <Icon key={star} className={cn('size-4', value < star * 2 - 1 && 'text-muted-foreground/50')} />
      })}
    </span>
  )
}

/** Picking a rating: five stars, the left half of a star gives a half; arrow keys step by halves. */
export function StarInput({ value, onChange }: { value: number | null; onChange: (value: number | null) => void }) {
  const t = useMessages(reviewMessages)
  const [hover, setHover] = useState<number | null>(null)
  const shown = hover ?? value ?? 0
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key]
    if (step) {
      event.preventDefault()
      onChange(Math.min(10, Math.max(1, (value ?? 0) + step)))
    } else if (event.key === 'Home') onChange(1)
    else if (event.key === 'End') onChange(10)
    else if (event.key === 'Delete' || event.key === 'Backspace') onChange(null)
  }
  return (
    <div className="flex items-center gap-3">
      <div
        role="slider"
        tabIndex={0}
        aria-label={t.rating}
        aria-valuemin={1}
        aria-valuemax={10}
        aria-valuenow={value ?? undefined}
        aria-valuetext={value ? t.stars(value) : t.noRating}
        onKeyDown={onKeyDown}
        onMouseLeave={() => setHover(null)}
        className="flex rounded-md text-amber-400 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const Icon = shown >= star * 2 ? IconStarFilled : shown === star * 2 - 1 ? IconStarHalfFilled : IconStar
          return (
            <span key={star} className="relative size-8 cursor-pointer">
              <Icon className={cn('size-8', shown < star * 2 - 1 && 'text-muted-foreground/50')} />
              {/* Two halves per star. */}
              {[star * 2 - 1, star * 2].map((half, index) => (
                <span
                  key={half}
                  className={cn('absolute inset-y-0 w-1/2', index ? 'right-0' : 'left-0')}
                  onMouseEnter={() => setHover(half)}
                  onClick={() => onChange(half)}
                />
              ))}
            </span>
          )
        })}
      </div>
      <span className="text-sm tabular-nums text-muted-foreground">{value ? `${(value / 2).toLocaleString()} / 5` : t.noRating}</span>
      {value !== null && (
        <Button variant="ghost" size="icon-sm" aria-label={t.clearRating} title={t.clearRating} onClick={() => onChange(null)}>
          <IconX />
        </Button>
      )}
    </div>
  )
}

// ---- text ----

/**
 * A review's text with blacked-out stretches drawn as bars. For others, the server already replaced those words with
 * blocks; the author (and administrators) get the words, struck through and marked, so they know what others don't see.
 */
export function ReviewText({ review, full, className }: { review: Pick<Review, 'text' | 'redacted' | 'spoiler'>; full?: boolean; className?: string }) {
  const t = useMessages(reviewMessages)
  const [revealed, setRevealed] = useState(false)
  if (!review.text) return null
  const parts: ReactNode[] = []
  let at = 0
  for (const { start, end } of review.redacted) {
    if (start > at) parts.push(review.text.slice(at, start))
    parts.push(
      full ? (
        <mark key={start} title={t.redactedTitle} className="rounded-sm bg-destructive/15 text-destructive line-through decoration-2">
          {review.text.slice(start, end)}
        </mark>
      ) : (
        <span key={start} title={t.redactedTitle} aria-label={t.redactedTitle} className="select-none rounded-sm bg-foreground/80 text-transparent">
          {review.text.slice(start, end)}
        </span>
      ),
    )
    at = end
  }
  parts.push(review.text.slice(at))
  const hidden = review.spoiler && !full && !revealed
  return (
    <div className={cn('relative', className)}>
      <p className={cn('whitespace-pre-line break-words text-sm leading-relaxed', hidden && 'pointer-events-none select-none blur-sm')} aria-hidden={hidden || undefined}>
        {parts}
      </p>
      {hidden && (
        <button type="button" onClick={() => setRevealed(true)} className="absolute inset-0 grid place-items-center rounded-md text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <span className="flex items-center gap-1.5 rounded-full bg-background/90 px-3 py-1 shadow">
            <IconEyeOff className="size-4" /> {t.showSpoiler}
          </span>
        </button>
      )}
    </div>
  )
}

/** What the author learns about moderation of their review. */
export function ModerationNotice({ review }: { review: Review }) {
  const t = useMessages(reviewMessages)
  const notes = [
    review.removed && t.hiddenOwn,
    review.redacted.length > 0 && t.redactedOwn,
    !!review.dormant?.length && t.dormantOwn(review.dormant.map((word) => `„${word}“`).join(', ')),
  ].filter(Boolean)
  if (!notes.length) return null
  return (
    <div className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-muted-foreground">
      {notes.map((note) => (
        <p key={note as string}>{note}</p>
      ))}
    </div>
  )
}

// ---- one review ----

/** One review: who, when, stars, text. `own` adds the author's view (moderation notes, edit). */
export function ReviewCard({ review, own, showTitle, onEdit, className }: { review: Review; own?: boolean; showTitle?: boolean; onEdit?: () => void; className?: string }) {
  const t = useMessages(reviewMessages)
  const { api } = useAuthedSession()
  const when = useRelativeTime(review.updated)
  const poster = showTitle ? reviewPoster(api.basePath, review) : undefined
  return (
    <article className={cn('flex gap-3 rounded-lg border bg-card/40 p-3', className)}>
      {showTitle ? (
        <Link to={reviewHref(review)} className="aspect-[2/3] w-16 shrink-0 overflow-hidden rounded-md bg-muted">
          {poster && <img src={poster} alt="" loading="lazy" className="size-full object-cover" onError={(event) => (event.currentTarget.style.visibility = 'hidden')} />}
        </Link>
      ) : (
        <Link to={`/listen/user/${review.user.id}`} className="shrink-0">
          <ProfileAvatar userId={review.user.id} name={review.user.name} tag={review.user.imageTag} className="size-9 text-xs" />
        </Link>
      )}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          {showTitle ? (
            <Link to={reviewHref(review)} className="truncate font-medium hover:underline">
              {review.title}
              {review.year && <span className="font-normal text-muted-foreground"> ({review.year})</span>}
            </Link>
          ) : (
            <Link to={`/listen/user/${review.user.id}`} className="truncate font-medium hover:underline">
              {review.user.name}
            </Link>
          )}
          {review.rating !== null && <Stars value={review.rating} />}
          <span className="text-xs text-muted-foreground">
            {when}
            {review.updated - review.created > 60_000 && ` · ${t.edited}`}
          </span>
          {showTitle && !own && (
            <Link to={`/listen/user/${review.user.id}`} className="text-xs text-muted-foreground hover:underline">
              · {review.user.name}
            </Link>
          )}
          {review.removed && <Badge variant="destructive">{t.hiddenBadge}</Badge>}
          {onEdit && (
            <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={t.editReview} title={t.editReview} onClick={onEdit}>
              <IconPencil />
            </Button>
          )}
        </div>
        <ReviewText review={review} full={own} />
        {own && <ModerationNotice review={review} />}
      </div>
    </article>
  )
}

// ---- writing ----

/** Writing or changing the user's review of a title, in a dialog. */
export function ReviewDialog({ target, review, open, onOpenChange }: { target: ReviewTarget; review: Review | null | undefined; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useMessages(reviewMessages)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{review ? t.yourReview : t.rate}</DialogTitle>
          <DialogDescription>
            {target.title}
            {target.year && ` (${target.year})`}
          </DialogDescription>
        </DialogHeader>
        {/* A fresh form each time it opens. */}
        {open && <ReviewForm target={target} review={review} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function ReviewForm({ target, review, onDone }: { target: ReviewTarget; review: Review | null | undefined; onDone: () => void }) {
  const t = useMessages(reviewMessages)
  const [rating, setRating] = useState<number | null>(review?.rating ?? null)
  const [text, setText] = useState(review?.text ?? '')
  const [spoiler, setSpoiler] = useState(review?.spoiler ?? false)
  const [confirming, setConfirming] = useState(false)
  const save = useSaveReview()
  const remove = useDeleteReviews()
  const empty = rating === null && !text.trim()
  const submit = () => {
    if (empty) return
    save.mutate(
      // The poster and library link of the review as it was stay unless the target knows better.
      { media: target.media, input: { title: target.title, year: target.year, poster: target.poster ?? review?.poster ?? null, itemId: target.itemId ?? review?.itemId ?? null, rating, text: text.trim(), spoiler } },
      {
        onSuccess: () => {
          toast.success(t.saved)
          onDone()
        },
        onError: () => toast.error(t.saveFailed),
      },
    )
  }
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <StarInput value={rating} onChange={setRating} />
      <div className="space-y-1">
        <label htmlFor="review-text" className="text-sm font-medium">
          {t.text}
        </label>
        <textarea
          id="review-text"
          value={text}
          maxLength={REVIEW_TEXT_LIMIT}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) submit()
          }}
          placeholder={t.textPlaceholder}
          rows={6}
          className="w-full resize-y rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-foreground/35 focus-visible:bg-background md:text-sm dark:bg-input/30"
        />
        {text.length > REVIEW_TEXT_LIMIT - 500 && <p className="text-right text-xs text-muted-foreground">{t.charsLeft(REVIEW_TEXT_LIMIT - text.length)}</p>}
      </div>
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <button
          type="button"
          role="switch"
          aria-checked={spoiler}
          onClick={() => setSpoiler(!spoiler)}
          className={cn('mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50', spoiler ? 'bg-primary' : 'bg-input')}
        >
          <span className={cn('size-4 rounded-full shadow transition-transform', spoiler ? 'translate-x-4 bg-primary-foreground' : 'bg-background')} />
        </button>
        <span>
          {t.spoiler}
          <span className="block text-xs text-muted-foreground">{t.spoilerHint}</span>
        </span>
      </label>
      {review && <ModerationNotice review={review} />}
      <DialogFooter>
        {review &&
          (confirming ? (
            <Button
              type="button"
              variant="destructive"
              className="sm:mr-auto"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate([target.media], {
                  onSuccess: () => {
                    toast.success(t.deleted(1))
                    onDone()
                  },
                  onError: () => toast.error(t.saveFailed),
                })
              }
            >
              <IconTrash /> {t.deleteConfirm}
            </Button>
          ) : (
            <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => setConfirming(true)}>
              <IconTrash /> {t.delete}
            </Button>
          ))}
        <Button type="button" variant="outline" onClick={onDone}>
          {t.cancel}
        </Button>
        <Button type="submit" disabled={empty || save.isPending} title={empty ? t.needsSomething : undefined}>
          {t.save}
        </Button>
      </DialogFooter>
    </form>
  )
}
