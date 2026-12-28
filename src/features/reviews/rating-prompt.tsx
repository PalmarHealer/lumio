import { IconStar, IconX } from '@tabler/icons-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router'
import { NoticeCard } from '@/components/notice-stack'
import { Button } from '@/components/ui/button'
import { useItem } from '@/features/items/queries'
import { useLocalSettings, useSettingsIfSignedIn } from '@/features/settings/local-settings'
import { defineMessages, useMessages } from '@/lib/i18n'
import { RecommendDialog } from './recommend-ui'
import { ReviewDialog } from './review-ui'
import { targetOf, useMediaReviews } from './reviews'

const messages = defineMessages({
  de: {
    question: (title: string) => `Wie fandest du „${title}“?`,
    hint: 'Deine Bewertung sehen die Leute, die dir folgen (je nach Datenschutz-Einstellung).',
    rate: 'Bewerten',
    later: 'Später',
    never: 'Nicht mehr fragen',
  },
  en: {
    question: (title: string) => `How did you like “${title}”?`,
    hint: 'People who follow you see your rating (as your privacy settings allow).',
    rate: 'Rate',
    later: 'Later',
    never: "Don't ask again",
  },
})

/** Titles already asked about on this device (each only once). */
const ASKED_KEY = 'lumio.ratingAsked'
/** From this rating on (of 10), saving offers recommending the title (as the Rate button does). */
const RECOMMEND_FROM = 8

function asked(): string[] {
  try {
    return JSON.parse(localStorage.getItem(ASKED_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}

function markAsked(id: string) {
  try {
    localStorage.setItem(ASKED_KEY, JSON.stringify([...asked().filter((entry) => entry !== id), id].slice(-500)))
  } catch {
    // Asked again next time, then.
  }
}

let pending: string | null = null
const listeners = new Set<() => void>()
function setPending(next: string | null) {
  pending = next
  for (const listener of listeners) listener()
}

/**
 * A film or series was just watched to its end (a film, or the last episode of a season): its rating is asked for
 * once the player is left, unless it was asked about before.
 */
export function offerRating(titleId: string) {
  if (asked().includes(titleId)) return
  setPending(titleId)
}

/** The card asking for the rating, in the notice corner (not over the player). */
export function RatingPrompt() {
  const titleId = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => pending,
  )
  const { pathname } = useLocation()
  // Mounted signed out too: nothing to ask then.
  const settings = useSettingsIfSignedIn()
  if (!titleId || !settings?.askToRate || pathname.startsWith('/play/')) return null
  return <Prompt key={titleId} titleId={titleId} />
}

function Prompt({ titleId }: { titleId: string }) {
  const t = useMessages(messages)
  const { update } = useLocalSettings()
  const item = useItem(titleId)
  const target = item.data ? targetOf(item.data) : null
  const reviews = useMediaReviews(target?.media ?? null)
  const [rating, setRating] = useState(false)
  const [recommending, setRecommending] = useState(false)
  // Set as soon as a good rating is saved (the dialog closes just before it says so).
  const goesOn = useRef(false)
  const done = () => {
    markAsked(titleId)
    setPending(null)
  }
  // Rated already: nothing to ask.
  const ratedBefore = !!reviews.data?.own && !rating && !recommending
  useEffect(() => {
    if (ratedBefore) done()
  })
  // Without the Lumio server, or rated already: nothing to show.
  if (!target || !reviews.data || ratedBefore) return null
  return (
    <>
      {!rating && !recommending && (
        <NoticeCard role="dialog" aria-label={t.question(target.title)}>
          <div className="flex gap-3">
            <IconStar className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-semibold">{t.question(target.title)}</p>
              <p className="text-sm text-muted-foreground">{t.hint}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" onClick={() => setRating(true)}>
                  {t.rate}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    update({ askToRate: false })
                    done()
                  }}
                >
                  {t.never}
                </Button>
              </div>
            </div>
            <button type="button" aria-label={t.later} title={t.later} onClick={done} className="-mr-1 -mt-1 grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground">
              <IconX className="size-4" />
            </button>
          </div>
        </NoticeCard>
      )}
      <ReviewDialog
        target={target}
        review={null}
        open={rating}
        onOpenChange={(open) => {
          setRating(open)
          // Closed: done, unless a good rating goes on to recommending (told right after closing).
          if (!open) queueMicrotask(() => !goesOn.current && done())
        }}
        onSaved={(value) => {
          if (value == null || value < RECOMMEND_FROM) return
          goesOn.current = true
          setRecommending(true)
        }}
      />
      <RecommendDialog
        target={target}
        open={recommending}
        onOpenChange={(open) => {
          setRecommending(open)
          if (!open) done()
        }}
      />
    </>
  )
}
