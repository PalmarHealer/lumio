import { IconExternalLink } from '@tabler/icons-react'
import { Navigate, useParams } from 'react-router'
import { FadeImage } from '@/components/media/fade-image'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { relayedImage } from '@/features/social/social'
import { useMessages } from '@/lib/i18n'
import { itemHref } from '@/lib/item-links'
import { tmdbUrl } from '@/lib/tmdb'
import { ItemReviews, LumioRatingBadge } from './item-reviews'
import { RecommendButton, RecommendedBy } from './recommend-ui'
import { reviewMessages } from './messages'
import { canSearchTmdb, tmdbTarget, useLibraryMatch, useTmdbTitle } from './reviews'

/**
 * A film or series outside the library (from TMDb), to review it: what it is and the reviews, like a title's page.
 * One that turns out to be in the library opens there instead.
 */
export function TitlePage() {
  const t = useMessages(reviewMessages)
  const { kind: rawKind, id } = useParams()
  const kind = rawKind === 'movie' || rawKind === 'tv' ? rawKind : undefined
  const title = useTmdbTitle(kind, id)
  const match = useLibraryMatch(title.data)
  if (match.data) return <Navigate to={itemHref(match.data)} replace />
  if (!kind || !id || !canSearchTmdb() || title.isError) return <p className="p-8 pt-24 text-muted-foreground">{t.titleFailed}</p>
  if (!title.data) {
    return (
      <div>
        <Skeleton className="h-72 rounded-none sm:h-96" />
        <div className="relative -mt-40 flex gap-6 px-4 sm:-mt-48 sm:px-8">
          <Skeleton className="aspect-[2/3] w-40 shrink-0 rounded-lg sm:w-56" />
        </div>
      </div>
    )
  }
  const data = title.data
  const backdrop = data.backdrop ? relayedImage(`https://image.tmdb.org/t/p/w1280${data.backdrop}`) : undefined
  const poster = data.poster ? relayedImage(`https://image.tmdb.org/t/p/w500${data.poster}`) : undefined
  return (
    <div className="pb-12">
      <div className="relative h-72 sm:h-96">
        {backdrop && <FadeImage src={backdrop} alt="" className="size-full object-cover object-top" />}
        <div className="absolute inset-0 bg-linear-to-t from-background via-background/60 to-transparent" />
      </div>
      <div className="relative -mt-40 flex flex-col items-start gap-6 px-4 sm:-mt-48 sm:flex-row sm:px-8">
        <div className="aspect-[2/3] w-40 shrink-0 self-start overflow-hidden rounded-lg bg-muted ring-1 ring-border sm:w-56">
          {poster && <FadeImage src={poster} alt="" className="size-full object-cover" />}
        </div>
        <div className="min-w-0 space-y-4 sm:pt-24">
          <h1 className="text-3xl font-semibold tracking-tight">{data.title}</h1>
          <p className="text-sm text-muted-foreground">{[data.year, kind === 'tv' ? t.show : t.movie, data.rating ? `TMDb ${data.rating.toFixed(1)}` : null].filter(Boolean).join(' · ')}</p>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">{t.notInLibrary}</Badge>
            {data.genres.map((genre) => (
              <Badge key={genre} variant="secondary">
                {genre}
              </Badge>
            ))}
          </div>
          <RecommendedBy media={tmdbTarget(data).media} />
          <div className="flex flex-wrap items-center gap-2 empty:hidden">
            <LumioRatingBadge media={tmdbTarget(data).media} />
          </div>
          {data.overview && <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{data.overview}</p>}
          <div className="flex flex-wrap gap-3">
            <RecommendButton target={tmdbTarget(data)} />
            <Button size="lg" variant="outline" nativeButton={false} render={<a href={tmdbUrl(kind, id)} target="_blank" rel="noreferrer" />}>
              {t.onTmdb} <IconExternalLink />
            </Button>
          </div>
        </div>
      </div>
      <ItemReviews target={tmdbTarget(data)} className="mt-10" />
    </div>
  )
}
