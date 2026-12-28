import { profileHref } from '@/lib/app-mode'
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'
import { BaseItemKind, ItemFields } from '@jellyfin/sdk/lib/generated-client/models'
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api'
import { IconPencil, IconPlus, IconSearch, IconSquare, IconSquareCheckFilled, IconTrash } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useDeferredValue, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { Link } from '@/components/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuthedSession } from '@/features/auth/session'
import { relayedImage, useSetPrivacy, useSocialMe, useSocialProfile } from '@/features/social/social'
import { useRelativeTime } from '@/features/social/social-ui'
import { portraitImageUrl } from '@/lib/images'
import { useMessages } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { reviewMessages } from './messages'
import { RecommendationsList } from './recommend-ui'
import { recommendationMessages } from './messages'
import { ModerationNotice, ReviewCard, ReviewDialog, ReviewText, Score } from './review-ui'
import {
  canSearchTmdb,
  reviewHref,
  reviewPoster,
  targetOf,
  tmdbTarget,
  useDeleteReviews,
  useMyReviews,
  useReviewFeed,
  useTmdbSearch,
  useUserReviews,
  type Review,
  type ReviewTarget,
  type ReviewVisibility,
} from './reviews'

type Filter = 'all' | 'movie' | 'tv' | 'library' | 'outside'
type Sort = 'newest' | 'rating' | 'title'

/** All of the user's reviews (to look through, add, change and delete), and those of the people they follow. */
export function ReviewsPage() {
  const t = useMessages(reviewMessages)
  const r = useMessages(recommendationMessages)
  const [search, setSearch] = useSearchParams()
  const requested = search.get('tab')
  const tab = requested === 'feed' || requested === 'recommendations' ? requested : 'mine'
  const showTab = (next: 'mine' | 'feed' | 'recommendations') =>
    setSearch((current) => {
      const params = new URLSearchParams(current)
      if (next !== 'mine') params.set('tab', next)
      else params.delete('tab')
      return params
    }, { replace: true })
  return (
    <div className="space-y-6 px-4 pb-12 pt-24 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">{t.reviews}</h1>
        <VisibilityPicker />
      </div>
      <div className="flex gap-1 rounded-lg bg-muted/60 p-0.5 text-sm sm:w-fit">
        {(['mine', 'feed', 'recommendations'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={tab === value}
            onClick={() => showTab(value)}
            className={cn(
              'flex-1 whitespace-nowrap rounded-md px-3 py-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              tab === value ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {value === 'mine' ? t.myReviews : value === 'feed' ? t.feed : r.tab}
          </button>
        ))}
      </div>
      {tab === 'mine' ? <MyReviews /> : tab === 'feed' ? <Feed /> : <RecommendationsList />}
    </div>
  )
}

/** Who sees the user's reviews (also in the privacy settings). */
export function VisibilityPicker({ id = 'review-visibility', className }: { id?: string; className?: string }) {
  const t = useMessages(reviewMessages)
  const me = useSocialMe()
  const save = useSetPrivacy()
  const value = (me.data?.privacy.reviews as ReviewVisibility | undefined) ?? 'public'
  const items = [
    { value: 'public', label: t.visibilityPublic },
    { value: 'friends', label: t.visibilityFriends },
    { value: 'private', label: t.visibilityPrivate },
  ]
  return (
    <div className={cn('flex flex-col gap-1 text-sm', className)}>
      <label htmlFor={id} className="text-muted-foreground">
        {t.visibility}
      </label>
      <Select value={value} items={items} disabled={!me.data} onValueChange={(picked) => picked && save.mutate({ reviews: picked as ReviewVisibility })}>
        <SelectTrigger id={id} className="w-72 max-w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function MyReviews() {
  const t = useMessages(reviewMessages)
  const reviews = useMyReviews()
  const remove = useDeleteReviews()
  const [term, setTerm] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('newest')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirming, setConfirming] = useState(false)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<{ target: ReviewTarget; review: Review | null } | null>(null)
  const query = useDeferredValue(term.trim().toLowerCase())

  const shown = useMemo(() => {
    const list = (reviews.data ?? []).filter((review) => {
      if (query && !review.title.toLowerCase().includes(query) && !review.text.toLowerCase().includes(query)) return false
      if (filter === 'movie') return !review.media.startsWith('tv:')
      if (filter === 'tv') return review.media.startsWith('tv:')
      if (filter === 'library') return !!review.itemId
      if (filter === 'outside') return !review.itemId
      return true
    })
    if (sort === 'rating') return [...list].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.updated - a.updated)
    if (sort === 'title') return [...list].sort((a, b) => a.title.localeCompare(b.title))
    return list
  }, [reviews.data, query, filter, sort])

  const visibleSelected = shown.filter((review) => selected.has(review.media))
  const allSelected = shown.length > 0 && visibleSelected.length === shown.length
  const toggle = (media: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(media)) next.delete(media)
      else next.add(media)
      return next
    })
  const deleteSelected = () =>
    remove.mutate(
      visibleSelected.map((review) => review.media),
      {
        onSuccess: ({ deleted }) => {
          toast.success(t.deleted(deleted))
          setSelected(new Set())
          setConfirming(false)
        },
        onError: () => toast.error(t.saveFailed),
      },
    )
  const edit = (review: Review) =>
    setEditing({ target: { media: review.media, title: review.title, year: review.year, poster: review.poster, itemId: review.itemId }, review })

  if (reviews.isError) return <p className="text-sm text-muted-foreground">{t.unavailable}</p>
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-sm">
          <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={term} onChange={(event) => setTerm(event.target.value)} placeholder={t.search} aria-label={t.search} className="h-9 pl-8" />
        </div>
        <Picker
          value={filter}
          onChange={setFilter}
          label={t.filterAll}
          items={[
            { value: 'all', label: t.filterAll },
            { value: 'movie', label: t.filterMovies },
            { value: 'tv', label: t.filterShows },
            { value: 'library', label: t.filterLibrary },
            { value: 'outside', label: t.filterOutside },
          ]}
        />
        <Picker
          value={sort}
          onChange={setSort}
          label={t.sortNewest}
          items={[
            { value: 'newest', label: t.sortNewest },
            { value: 'rating', label: t.sortRating },
            { value: 'title', label: t.sortTitle },
          ]}
        />
        <Button size="lg" className="ml-auto" onClick={() => setAdding(true)}>
          <IconPlus /> {t.newReview}
        </Button>
      </div>

      {reviews.data && reviews.data.length > 0 && (
        <div className="flex min-h-9 flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <CheckBox checked={allSelected} label={t.selectAll} onChange={() => setSelected(allSelected ? new Set() : new Set(shown.map((review) => review.media)))} />
          <span>{visibleSelected.length ? t.selected(visibleSelected.length) : t.count(shown.length)}</span>
          {visibleSelected.length > 0 &&
            (confirming ? (
              <Button variant="destructive" size="sm" disabled={remove.isPending} onClick={deleteSelected}>
                <IconTrash /> {t.deleteConfirm}
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setConfirming(true)}>
                <IconTrash /> {t.deleteSelected}
              </Button>
            ))}
        </div>
      )}

      {reviews.isLoading && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-lg" />)}
      {reviews.data && !reviews.data.length && <p className="max-w-xl text-sm text-muted-foreground">{t.empty}</p>}
      {reviews.data && reviews.data.length > 0 && !shown.length && <p className="text-sm text-muted-foreground">{t.emptyFilter}</p>}
      <ul className="grid gap-2">
        {shown.map((review) => (
          <ReviewRow key={review.id} review={review} selected={selected.has(review.media)} onSelect={() => toggle(review.media)} onEdit={() => edit(review)} />
        ))}
      </ul>

      <AddReviewDialog
        open={adding}
        onOpenChange={setAdding}
        mine={reviews.data ?? []}
        onPick={(target, review) => {
          setAdding(false)
          setEditing({ target, review })
        }}
      />
      {editing && <ReviewDialog target={editing.target} review={editing.review} open onOpenChange={(open) => !open && setEditing(null)} />}
    </div>
  )
}

function Picker<T extends string>({ value, onChange, items, label }: { value: T; onChange: (value: T) => void; items: Array<{ value: T; label: string }>; label: string }) {
  return (
    <Select value={value} items={items} onValueChange={(picked) => picked && onChange(picked as T)}>
      <SelectTrigger aria-label={label} className="h-9 w-auto min-w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** A check box drawn by the app (no native one). */
function CheckBox({ checked, label, onChange }: { checked: boolean; label: string; onChange: () => void }) {
  const Icon = checked ? IconSquareCheckFilled : IconSquare
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={onChange}
      className={cn('grid size-8 shrink-0 place-items-center rounded-md outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring', checked ? 'text-primary' : 'text-muted-foreground')}
    >
      <Icon className="size-5" />
    </button>
  )
}

/** One of the user's reviews in their list: select, open the title, edit, see moderation. */
function ReviewRow({ review, selected, onSelect, onEdit }: { review: Review; selected: boolean; onSelect: () => void; onEdit: () => void }) {
  const t = useMessages(reviewMessages)
  const { api } = useAuthedSession()
  const when = useRelativeTime(review.updated)
  const poster = reviewPoster(api.basePath, review)
  return (
    <li className={cn('flex items-start gap-3 rounded-lg border p-2 transition-colors', selected ? 'border-primary/50 bg-primary/5' : 'bg-card/40')}>
      <CheckBox checked={selected} label={t.select(review.title)} onChange={onSelect} />
      <Link to={reviewHref(review)} className="aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-md bg-muted sm:w-16">
        {poster && <img src={poster} alt="" loading="lazy" className="size-full object-cover" onError={(event) => (event.currentTarget.style.visibility = 'hidden')} />}
      </Link>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link to={reviewHref(review)} className="truncate font-medium hover:underline">
            {review.title}
          </Link>
          {review.year && <span className="text-sm text-muted-foreground">{review.year}</span>}
          <Badge variant="secondary">{review.media.startsWith('tv:') ? t.show : t.movie}</Badge>
          {!review.itemId && <Badge variant="outline">{t.notInLibrary}</Badge>}
          {review.removed && <Badge variant="destructive">{t.hiddenBadge}</Badge>}
          {!review.removed && review.moderated && <Badge variant="destructive">{t.moderatedBadge}</Badge>}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {review.rating !== null && <Score value={review.rating} />}
          <span>{when}</span>
        </div>
        <ReviewText review={review} full className="line-clamp-3 text-muted-foreground" />
        <ModerationNotice review={review} />
      </div>
      <Button variant="ghost" size="icon" aria-label={t.editReview} title={t.editReview} onClick={onEdit}>
        <IconPencil />
      </Button>
    </li>
  )
}

function Feed() {
  const t = useMessages(reviewMessages)
  const feed = useReviewFeed()
  const list = feed.data?.pages.flat() ?? []
  if (feed.isError) return <p className="text-sm text-muted-foreground">{t.unavailable}</p>
  return (
    <div className="grid gap-3">
      {feed.isLoading && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-28 rounded-lg" />)}
      {feed.data && !list.length && <p className="text-sm text-muted-foreground">{t.feedEmpty}</p>}
      {list.map((review) => (
        <ReviewCard key={review.id} review={review} showTitle />
      ))}
      {feed.hasNextPage && (
        <Button variant="outline" disabled={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>
          {t.loadMore}
        </Button>
      )}
    </div>
  )
}

// ---- adding ----

/** Finding a title to review: in the library, or anywhere TMDb knows. */
function AddReviewDialog({ open, onOpenChange, mine, onPick }: { open: boolean; onOpenChange: (open: boolean) => void; mine: Review[]; onPick: (target: ReviewTarget, review: Review | null) => void }) {
  const t = useMessages(reviewMessages)
  const [term, setTerm] = useState('')
  const query = useDeferredValue(term.trim())
  const library = useLibrarySearch(open ? query : '')
  const tmdb = useTmdbSearch(open ? query : '')
  const { api } = useAuthedSession()
  const byMedia = new Map(mine.map((review) => [review.media, review]))
  // A TMDb result that is in the library shows once, as the library's.
  const libraryMedia = new Set((library.data ?? []).map((item) => targetOf(item)?.media))
  const pick = (target: ReviewTarget) => onPick(target, byMedia.get(target.media) ?? null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t.addTitle}</DialogTitle>
        </DialogHeader>
        <div className="relative">
          <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input autoFocus value={term} onChange={(event) => setTerm(event.target.value)} placeholder={t.addSearch} aria-label={t.addSearch} className="h-9 pl-8" />
        </div>
        {!canSearchTmdb() && <p className="text-xs text-muted-foreground">{t.noTmdb}</p>}
        <ul className="-mx-2 max-h-[55svh] space-y-0.5 overflow-y-auto [scrollbar-width:thin]">
          {(library.data ?? []).map((item) => {
            const target = targetOf(item)
            if (!target) return null
            return (
              <PickRow
                key={item.Id}
                poster={portraitImageUrl(api, item, { fillHeight: 120 })}
                title={target.title}
                year={target.year}
                kind={item.Type === 'Series' ? t.show : t.movie}
                note={t.inLibrary}
                reviewed={byMedia.has(target.media)}
                onPick={() => pick(target)}
              />
            )
          })}
          {(tmdb.data ?? [])
            .filter((title) => !libraryMedia.has(`${title.kind}:${title.id}`))
            .map((title) => (
              <PickRow
                key={`${title.kind}:${title.id}`}
                poster={title.poster ? relayedImage(`https://image.tmdb.org/t/p/w92${title.poster}`) : undefined}
                title={title.title}
                year={title.year}
                kind={title.kind === 'tv' ? t.show : t.movie}
                reviewed={byMedia.has(`${title.kind}:${title.id}`)}
                onPick={() => pick(tmdbTarget(title))}
              />
            ))}
          {query.length > 1 && !library.isFetching && !tmdb.isFetching && !library.data?.length && !tmdb.data?.length && (
            <li className="px-2 py-4 text-sm text-muted-foreground">{t.noResults}</li>
          )}
        </ul>
      </DialogContent>
    </Dialog>
  )
}

function PickRow({ poster, title, year, kind, note, reviewed, onPick }: { poster?: string; title: string; year: number | null; kind: string; note?: string; reviewed: boolean; onPick: () => void }) {
  const t = useMessages(reviewMessages)
  return (
    <li>
      <button type="button" onClick={onPick} className="flex w-full items-center gap-3 rounded-md p-2 text-left outline-none transition-colors hover:bg-muted focus-visible:bg-muted">
        <span className="aspect-[2/3] w-10 shrink-0 overflow-hidden rounded bg-muted">{poster && <img src={poster} alt="" loading="lazy" className="size-full object-cover" />}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          <span className="block text-xs text-muted-foreground">{[year, kind, note, reviewed && t.reviewed].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    </li>
  )
}

function useLibrarySearch(term: string) {
  const { api, session } = useAuthedSession()
  return useQuery({
    queryKey: ['review-library-search', session.userId, term],
    enabled: term.length > 1,
    staleTime: 60_000,
    placeholderData: (previous) => previous,
    queryFn: async (): Promise<BaseItemDto[]> =>
      (
        await getLibraryApi(api).getItems({
          userId: session.userId,
          searchTerm: term,
          recursive: true,
          includeItemTypes: [BaseItemKind.Movie, BaseItemKind.Series],
          fields: [ItemFields.ProviderIds, ItemFields.PrimaryImageAspectRatio],
          limit: 12,
          enableTotalRecordCount: false,
        })
      ).data.Items ?? [],
  })
}

// ---- someone else's list ----

/** Someone's reviews, as their setting lets the user see them. */
export function UserReviewsPage() {
  const t = useMessages(reviewMessages)
  const { id } = useParams()
  const profile = useSocialProfile(id)
  const { session } = useAuthedSession()
  const reviews = useUserReviews(id)
  const name = profile.data?.person.name || '…'
  const status = (reviews.error as { status?: number } | null)?.status
  return (
    <div className="space-y-6 px-4 pb-12 pt-24 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight">
        <Link to={profileHref(id ?? '')} className="hover:underline">
          {t.theirReviews(name)}
        </Link>
      </h1>
      {status === 403 && <p className="text-sm text-muted-foreground">{t.notShared(name)}</p>}
      {reviews.isError && status !== 403 && <p className="text-sm text-muted-foreground">{t.unavailable}</p>}
      {reviews.isLoading && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-28 rounded-lg" />)}
      {reviews.data && !reviews.data.length && <p className="text-sm text-muted-foreground">{t.theirEmpty(name)}</p>}
      <div className="grid gap-3">
        {reviews.data?.map((review) => (
          <ReviewCard key={review.id} review={review} showTitle own={review.user.id === session.userId} />
        ))}
      </div>
    </div>
  )
}
