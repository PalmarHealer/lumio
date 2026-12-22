import { IconStar } from '@tabler/icons-react'
import { useState } from 'react'
import { Link } from '@/components/link'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useMessages } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { reviewMessages } from './messages'
import { ReviewCard, ReviewDialog, Stars } from './review-ui'
import { useMediaReviews, type ReviewTarget } from './reviews'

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
  const rated = [own, ...others].filter((review) => review && review.rating !== null && !review.removed)
  const average = rated.length ? rated.reduce((sum, review) => sum + review!.rating!, 0) / rated.length : null
  return (
    <section className={cn('space-y-4 px-4 sm:px-8', className)}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold tracking-tight">
          <Link to="/reviews" className="hover:underline">
            {t.reviews}
          </Link>
        </h2>
        {average !== null && (
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <Stars value={Math.round(average)} />
            {t.average((average / 2).toLocaleString(undefined, { maximumFractionDigits: 1 }), rated.length)}
          </span>
        )}
        {reviews.data && !own && (
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => setEditing(true)}>
            <IconStar /> {t.rate}
          </Button>
        )}
      </div>
      {reviews.isLoading && <Skeleton className="h-20 rounded-lg" />}
      <div className="grid max-w-3xl gap-3">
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
