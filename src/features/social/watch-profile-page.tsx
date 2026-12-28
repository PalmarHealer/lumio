import { IconCopy, IconSend } from '@tabler/icons-react'
import { useState } from 'react'
import { Navigate, useParams } from 'react-router'
import { Link } from '@/components/link'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuthedSession } from '@/features/auth/session'
import { ProfileAvatar, ProfileCard } from '@/features/listen/profile-page'
import { useProfile } from '@/features/listen/profiles'
import { ReviewCard } from '@/features/reviews/review-ui'
import { useUserReviews } from '@/features/reviews/reviews'
import { useUserConfiguration } from '@/features/settings/use-user-configuration'
import { profileHref } from '@/lib/app-mode'
import { defineMessages, useMessages } from '@/lib/i18n'
import { toast } from 'sonner'
import { ActivityLine } from './social-ui'
import { useSocialFollow, useSocialMe, useSocialProfile } from './social'

const messages = defineMessages({
  de: {
    profile: 'Profil',
    friend: 'Freund*in',
    followsYou: 'Folgt dir',
    follow: 'Folgen',
    followed: 'Folge ich',
    followers: (n: number) => (n === 1 ? '1 Follower' : `${n} Follower`),
    following: (n: number) => `${n} folge ich`,
    inListen: 'Profil in Music',
    copyLink: 'Link kopieren',
    linkCopied: 'Link kopiert',
    watching: 'Gerade',
    lastActivity: 'Zuletzt',
    noActivity: 'Gerade nichts.',
    reviews: 'Bewertungen',
    allReviews: 'Alle anzeigen',
    noReviews: 'Noch keine Bewertungen.',
    hiddenReviews: 'Die Bewertungen sind nicht für dich freigegeben.',
    followingRow: 'Folgt',
    recommendHint: 'Folgt ihr euch, könnt ihr euch Filme und Serien empfehlen (je nach Datenschutz-Einstellung).',
    unknown: 'Unbekannt',
  },
  en: {
    profile: 'Profile',
    friend: 'Friend',
    followsYou: 'Follows you',
    follow: 'Follow',
    followed: 'Following',
    followers: (n: number) => (n === 1 ? '1 follower' : `${n} followers`),
    following: (n: number) => `${n} following`,
    inListen: 'Profile in Music',
    copyLink: 'Copy link',
    linkCopied: 'Link copied',
    watching: 'Now',
    lastActivity: 'Last',
    noActivity: 'Nothing right now.',
    reviews: 'Reviews',
    allReviews: 'Show all',
    noReviews: 'No reviews yet.',
    hiddenReviews: 'Their reviews aren’t shared with you.',
    followingRow: 'Following',
    recommendHint: 'Following each other, you can recommend films and series to each other (as your privacy settings allow).',
    unknown: 'Unknown',
  },
})

/**
 * Someone's profile in Watch: the same person and the same follows as in Music (following here follows there), with
 * what Watch cares about: their reviews and what they play now, for friends.
 */
export function WatchProfilePage() {
  const { id = '' } = useParams()
  const t = useMessages(messages)
  const { session } = useAuthedSession()
  const userId = id === 'me' ? session.userId : id
  const own = userId === session.userId
  const profile = useProfile(userId)
  const me = useUserConfiguration()
  const socialMe = useSocialMe()
  const socialOther = useSocialProfile(own ? undefined : userId)
  const social = own ? socialMe.data : socialOther.data
  const follow = useSocialFollow()
  const reviews = useUserReviews(userId)
  const [showAll, setShowAll] = useState(false)
  if (id === 'me') return <Navigate to={profileHref(session.userId, 'watch')} replace />

  const tag = own ? me.data?.PrimaryImageTag : (profile.data?.PrimaryImageTag ?? social?.person.imageTag)
  const name = profile.data?.Name ?? (social?.person.name || (profile.isLoading ? '' : t.unknown))
  const following = !!social?.youFollow
  const list = reviews.data ?? []
  const shown = showAll ? list : list.slice(0, 6)
  const followedPeople = own ? (socialMe.data?.following ?? []) : (social?.following ?? [])

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(new URL(profileHref(userId, 'watch'), window.location.origin).toString())
      toast.success(t.linkCopied)
    } catch {
      // No clipboard here.
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 pb-12 pt-24 sm:px-8">
      <header className="flex flex-col gap-6 sm:flex-row sm:items-end">
        <ProfileAvatar userId={userId} name={name} tag={tag} className="size-36 text-5xl shadow-xl sm:size-44" />
        <div className="min-w-0 flex-1 space-y-3">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            {t.profile}
            {social?.friend && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground">{t.friend}</span>}
            {!social?.friend && social?.followsYou && !own && <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{t.followsYou}</span>}
          </p>
          {profile.isLoading ? <Skeleton className="h-12 w-64" /> : <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-6xl">{name}</h1>}
          {social && (
            <p className="text-sm text-muted-foreground">
              <Link to={`${profileHref(userId, 'watch')}/followers`} className="hover:underline">
                {t.followers(social.followerCount)}
              </Link>
              {' · '}
              <Link to={`${profileHref(userId, 'watch')}/following`} className="hover:underline">
                {t.following(own ? (socialMe.data?.following?.length ?? 0) : social.followingCount)}
              </Link>
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {!own && (
              <Button variant={following ? 'outline' : 'default'} aria-pressed={following} disabled={follow.isPending} onClick={() => follow.mutate({ userId, follow: !following })}>
                {following ? t.followed : t.follow}
              </Button>
            )}
            <Button variant="outline" nativeButton={false} render={<Link to={profileHref(userId, 'listen')} />}>
              {t.inListen}
            </Button>
            <Button variant="ghost" size="icon" aria-label={t.copyLink} title={t.copyLink} onClick={() => void copyLink()}>
              <IconCopy />
            </Button>
          </div>
          {!own && !social?.friend && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <IconSend className="size-3.5" /> {t.recommendHint}
            </p>
          )}
        </div>
      </header>

      {/* Friends see what the other plays (when shared): now, or last. */}
      {!own && social?.friend && (
        <section className="max-w-xl rounded-xl bg-muted/60 p-4">
          {social.activity ? (
            <>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{social.activity.playing ? t.watching : t.lastActivity}</p>
              <ActivityLine activity={social.activity} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t.noActivity}</p>
          )}
        </section>
      )}

      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold tracking-tight">{t.reviews}</h2>
          {list.length > shown.length && (
            <button type="button" onClick={() => setShowAll(true)} className="ml-auto text-sm font-medium text-muted-foreground hover:text-foreground hover:underline">
              {t.allReviews}
            </button>
          )}
        </div>
        {reviews.isLoading && <Skeleton className="h-24 rounded-lg" />}
        {reviews.isError && <p className="text-sm text-muted-foreground">{t.hiddenReviews}</p>}
        {reviews.isSuccess && !list.length && <p className="text-sm text-muted-foreground">{t.noReviews}</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {shown.map((review) => (
            <ReviewCard key={review.id} review={review} own={own} showTitle />
          ))}
        </div>
      </section>

      {followedPeople.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">{t.followingRow}</h2>
          <div className="-mx-3 flex gap-1 overflow-x-auto pb-2">
            {followedPeople.map((person) => (
              <ProfileCard key={person.id} userId={person.id} name={person.name || undefined} imageTag={person.imageTag} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
