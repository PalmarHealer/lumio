import { IconSearch, IconSend, IconSquare, IconSquareCheckFilled, IconX } from '@tabler/icons-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Link } from '@/components/link'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuthedSession } from '@/features/auth/session'
import { ProfileAvatar } from '@/features/listen/profile-page'
import { useRelativeTime } from '@/features/social/social-ui'
import { useMessages } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { recommendationMessages } from './messages'
import {
  NOTE_LIMIT,
  useDeleteRecommendation,
  useDismissRecommendation,
  useMediaRecommendations,
  useReceivedRecommendations,
  useRecommend,
  useRecommendablePeople,
  useSentRecommendations,
  type Recommendation,
} from './recommendations'
import { reviewHref, reviewPoster, type ReviewTarget } from './reviews'
import { profileHref } from '@/lib/app-mode'

/** The "Recommend" button of a title's page, with its dialog. */
export function RecommendButton({ target, className }: { target: ReviewTarget; className?: string }) {
  const t = useMessages(recommendationMessages)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="lg" variant="outline" className={className} onClick={() => setOpen(true)}>
        <IconSend /> {t.recommend}
      </Button>
      <RecommendDialog target={target} open={open} onOpenChange={setOpen} />
    </>
  )
}

/** Picking people (those who let the user recommend things to them) and a note. */
export function RecommendDialog({ target, open, onOpenChange }: { target: ReviewTarget; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useMessages(recommendationMessages)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t.recommendTitle}</DialogTitle>
          <DialogDescription>
            {target.title}
            {target.year && ` (${target.year})`}
          </DialogDescription>
        </DialogHeader>
        {open && <RecommendForm target={target} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function RecommendForm({ target, onDone }: { target: ReviewTarget; onDone: () => void }) {
  const t = useMessages(recommendationMessages)
  const people = useRecommendablePeople(true)
  const existing = useMediaRecommendations(target.media)
  const recommend = useRecommend()
  const takeBack = useDeleteRecommendation()
  const [term, setTerm] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [note, setNote] = useState('')
  const sentTo = new Map((existing.data?.sent ?? []).map((entry) => [entry.to.id, entry]))
  const query = term.trim().toLowerCase()
  const shown = (people.data ?? []).filter((person) => !query || person.name.toLowerCase().includes(query))
  const toggle = (id: string) =>
    setPicked((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const send = () =>
    recommend.mutate(
      { target, to: [...picked], note: note.trim() },
      {
        onSuccess: ({ sent, refused }) => {
          if (sent.length) toast.success(t.sent(sent.length))
          if (refused.length) toast.error(t.refused(refused.length))
          onDone()
        },
        onError: () => toast.error(t.failed),
      },
    )
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{t.recommendTo}</p>
      {(people.data?.length ?? 0) > 6 && (
        <div className="relative">
          <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={term} onChange={(event) => setTerm(event.target.value)} placeholder={t.searchPeople} aria-label={t.searchPeople} className="h-9 pl-8" />
        </div>
      )}
      {people.isLoading && <Skeleton className="h-24 rounded-md" />}
      {people.data && !people.data.length && <p className="text-sm text-muted-foreground">{t.noPeople}</p>}
      <ul className="-mx-2 max-h-64 space-y-0.5 overflow-y-auto [scrollbar-width:thin]">
        {shown.map((person) => {
          const checked = picked.has(person.id)
          const already = sentTo.get(person.id)
          const Icon = checked ? IconSquareCheckFilled : IconSquare
          return (
            <li key={person.id} className="flex items-center gap-1">
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                onClick={() => toggle(person.id)}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-2 text-left outline-none transition-colors hover:bg-muted focus-visible:bg-muted"
              >
                <Icon className={cn('size-5 shrink-0', checked ? 'text-primary' : 'text-muted-foreground')} />
                <ProfileAvatar userId={person.id} name={person.name} tag={person.imageTag} className="size-8 text-xs" />
                <span className="min-w-0 flex-1 truncate text-sm">{person.name}</span>
                {already && <span className="shrink-0 text-xs text-muted-foreground">{t.alreadySent}</span>}
              </button>
              {already && (
                <Button variant="ghost" size="sm" disabled={takeBack.isPending} onClick={() => takeBack.mutate(already.id, { onError: () => toast.error(t.failed) })}>
                  {t.takeBack}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      <div className="space-y-1">
        <label htmlFor="recommend-note" className="text-sm font-medium">
          {t.note}
        </label>
        <textarea
          id="recommend-note"
          value={note}
          maxLength={NOTE_LIMIT}
          onChange={(event) => setNote(event.target.value)}
          placeholder={t.notePlaceholder}
          rows={3}
          className="w-full resize-y rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-foreground/35 focus-visible:bg-background md:text-sm dark:bg-input/30"
        />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          {t.cancel}
        </Button>
        <Button disabled={!picked.size || recommend.isPending} onClick={send}>
          <IconSend /> {t.send(picked.size)}
        </Button>
      </DialogFooter>
    </div>
  )
}

/** "Recommended by …" on a title's page: who recommended it to the user, with their notes; the X puts it away. */
export function RecommendedBy({ media, className }: { media: string | null; className?: string }) {
  const t = useMessages(recommendationMessages)
  const recommendations = useMediaRecommendations(media)
  const dismiss = useDismissRecommendation()
  const received = (recommendations.data?.received ?? []).filter((entry) => !entry.dismissed)
  if (!received.length) return null
  const names = received.map((entry) => entry.from.name)
  const joined = names.length > 1 ? `${names.slice(0, -1).join(', ')} ${t.and} ${names[names.length - 1]}` : names[0]!
  const withNotes = received.filter((entry) => entry.note)
  return (
    <div className={cn('max-w-2xl space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3', className)}>
      <div className="flex items-start gap-2">
        <p className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium">
          <span className="flex shrink-0 -space-x-2">
            {received.slice(0, 4).map((entry) => (
              <ProfileAvatar key={entry.id} userId={entry.from.id} name={entry.from.name} tag={entry.from.imageTag} className="size-6 text-[0.6rem] ring-2 ring-background" />
            ))}
          </span>
          {t.recommendedBy(joined)}
        </p>
        {/* Puts all of them away (each stays in the recommendations list until then). */}
        <Button
          variant="ghost"
          size="icon-xs"
          className="-mr-1 -mt-0.5 shrink-0"
          aria-label={t.dismiss}
          title={t.dismiss}
          disabled={dismiss.isPending}
          onClick={() => received.forEach((entry) => dismiss.mutate({ id: entry.id, dismissed: true }))}
        >
          <IconX />
        </Button>
      </div>
      {withNotes.map((entry) => (
        <p key={entry.id} className="whitespace-pre-line break-words text-sm text-muted-foreground">
          {/* With one recommendation the name is already in the heading. */}
          {received.length > 1 && (
            <>
              <Link to={profileHref(entry.from.id)} className="font-medium text-foreground hover:underline">
                {entry.from.name}
              </Link>
              :{' '}
            </>
          )}
          {entry.note}
        </p>
      ))}
    </div>
  )
}

/** The recommendations tab of the reviews page: to the user and by the user. */
export function RecommendationsList() {
  const t = useMessages(recommendationMessages)
  const [side, setSide] = useState<'received' | 'sent'>('received')
  const received = useReceivedRecommendations()
  const sent = useSentRecommendations()
  const list = side === 'received' ? received : sent
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(['received', 'sent'] as const).map((value) => (
          <Button key={value} size="sm" variant={side === value ? 'default' : 'outline'} onClick={() => setSide(value)}>
            {value === 'received' ? t.received : t.sentTab}
            {value === 'received' && !!received.data?.length && ` (${received.data.length})`}
          </Button>
        ))}
      </div>
      {list.isLoading && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24 rounded-lg" />)}
      {list.data && !list.data.length && <p className="text-sm text-muted-foreground">{side === 'received' ? t.receivedEmpty : t.sentEmpty}</p>}
      <ul className="grid gap-2">
        {list.data?.map((entry) => (
          <RecommendationRow key={entry.id} entry={entry} side={side} />
        ))}
      </ul>
    </div>
  )
}

function RecommendationRow({ entry, side }: { entry: Recommendation; side: 'received' | 'sent' }) {
  const t = useMessages(recommendationMessages)
  const { api } = useAuthedSession()
  const when = useRelativeTime(entry.created)
  const dismiss = useDismissRecommendation()
  const remove = useDeleteRecommendation()
  const poster = reviewPoster(api.basePath, entry)
  const person = side === 'received' ? entry.from : entry.to
  return (
    <li className="flex items-start gap-3 rounded-lg border bg-card/40 p-2">
      <Link to={reviewHref(entry)} className="aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-md bg-muted">
        {poster && <img src={poster} alt="" loading="lazy" className="size-full object-cover" onError={(event) => (event.currentTarget.style.visibility = 'hidden')} />}
      </Link>
      <div className="min-w-0 flex-1 space-y-1">
        <Link to={reviewHref(entry)} className="block truncate font-medium hover:underline">
          {entry.title}
          {entry.year && <span className="font-normal text-muted-foreground"> ({entry.year})</span>}
        </Link>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <ProfileAvatar userId={person.id} name={person.name} tag={person.imageTag} className="size-5 text-[0.55rem]" />
          {side === 'received' ? person.name : t.toPerson(person.name)} · {when}
        </p>
        {entry.note && <p className="whitespace-pre-line break-words text-sm">{entry.note}</p>}
      </div>
      {side === 'received' ? (
        <Button variant="ghost" size="sm" disabled={dismiss.isPending} onClick={() => dismiss.mutate({ id: entry.id, dismissed: true })}>
          {t.dismiss}
        </Button>
      ) : (
        <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={() => remove.mutate(entry.id)}>
          {t.takeBack}
        </Button>
      )}
    </li>
  )
}
