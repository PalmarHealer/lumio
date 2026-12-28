import { IconMessageStar, IconStar } from '@tabler/icons-react'
import { useState } from 'react'
import { Link } from '@/components/link'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useMessages } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { reviewMessages } from './messages'
import { RecommendDialog } from './recommend-ui'
import { ReviewCard, ReviewDialog, Score } from './review-ui'
import { averageRating, scoreText, useMediaReviews, type Media, type ReviewTarget } from './reviews'

/**
 * The reviews on a title's page: the user's own (written, changed and deleted right here) and those of the people
 * they follow whose settings let them see them. Quietly absent without the Lumio server.
 */
export function ItemReviews({ target, className }: { target: ReviewTarget; className?: string }) {
  const t = useMessages(reviewMessages)
  const reviews = useMediaReviews(target.media)
  const [editing, setEditing] = useState(false)
  if (reviews.isError) return null
  const own = reviews.data?.own ?? null
  const others = reviews.data?.others ?? []
  const average = averageRating(reviews.data)
  return (
    <section id="reviews" className={cn('scroll-mt-24 space-y-4 px-4 sm:px-8', className)}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          <Link to="/reviews" className="hover:underline">
            {t.reviews}
          </Link>
        </h2>
        {average && (
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <Score value={average.value} />
            {t.average(average.count)}
          </span>
        )}
        {reviews.data && !own && (
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => setEditing(true)}>
            <IconStar /> {t.rate}
          </Button>
        )}
      </div>
      {reviews.isLoading && <Skeleton className="h-20 rounded-lg" />}
      <div className="grid gap-3">
        {own && <ReviewCard review={own} own onEdit={() => setEditing(true)} className="border-primary/30" />}
        {others.map((review) => (
          <ReviewCard key={review.id} review={review} />
        ))}
        {reviews.data && !others.length && <p className="text-sm text-muted-foreground">{t.nobodyYet}</p>}
      </div>
      <ReviewDialog target={target} review={own} open={editing} onOpenChange={setEditing} />
    </section>
  )
}

/**
 * The Lumio rating next to TMDB's and the Tomatometer at the top of a title's page: the average of the reviews the user
 * sees there; it jumps down to them. Absent without any (or without the Lumio server).
 */
export function LumioRatingBadge({ media }: { media: Media | null }) {
  const t = useMessages(reviewMessages)
  const reviews = useMediaReviews(media)
  const average = averageRating(reviews.data)
  if (!average) return null
  const text = average.value.toLocaleString(undefined, { maximumFractionDigits: 1 })
  return (
    <a
      href="#reviews"
      title={`${t.score(text)} · ${t.average(average.count)}`}
      onClick={(event) => {
        event.preventDefault()
        document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth' })
      }}
      className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      <IconMessageStar className={cn('size-3.5', scoreText(average.value))} />
      <span className="text-muted-foreground">Lumio</span>
      <span className="tabular-nums">
        {text}
        <span className="text-muted-foreground">/10</span>
      </span>
      <span className="text-muted-foreground">({average.count})</span>
    </a>
  )
}

/** From this rating on (of 10), saving it offers to recommend the title to people. */
const RECOMMEND_FROM = 8

/**
 * "Rate" among a title's big buttons (the user's own score once rated; it opens the same dialog to change it). A good
 * rating goes on to recommending it; recommending stays its own button too, without rating.
 */
export function RateButton({ target }: { target: ReviewTarget }) {
  const t = useMessages(reviewMessages)
  const reviews = useMediaReviews(target.media)
  const [editing, setEditing] = useState(false)
  const [recommending, setRecommending] = useState(false)
  if (reviews.isError) return null
  const own = reviews.data?.own ?? null
  return (
    <>
      <Button size="lg" variant="outline" aria-pressed={!!own} disabled={!reviews.data} onClick={() => setEditing(true)}>
        <IconStar className={own?.rating != null ? scoreText(own.rating) : undefined} /> {own?.rating != null ? `${own.rating}/10` : own ? t.yourReview : t.rate}
      </Button>
      <ReviewDialog
        target={target}
        review={own}
        open={editing}
        onOpenChange={setEditing}
        onSaved={(rating) => rating != null && rating >= RECOMMEND_FROM && setRecommending(true)}
      />
      <RecommendDialog target={target} open={recommending} onOpenChange={setRecommending} />
    </>
  )
}
