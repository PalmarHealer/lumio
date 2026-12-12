import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api'
import { IconThumbDown, IconThumbDownFilled, IconThumbUp, IconThumbUpFilled, IconUserCheck, IconUserX, IconX } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useAuthedSession } from '@/features/auth/session'
import { useItem } from '@/features/items/queries'
import { Section } from '@/features/settings/fields'
import { useLocalSettings, type TasteExclusions, type TasteFeedback } from '@/features/settings/local-settings'
import { defineMessages, useMessages } from '@/lib/i18n'

/**
 * The taste profile: what the user listens to and likes, which the personal mixes, radios and the "your artists" rows
 * are built from. As on Spotify, artists, albums, songs and playlists can be left out of it (a child's audio plays,
 * a playlist for a party), so playing them doesn't shape what Lumio suggests. Kept with the account.
 */
export type TasteKind = keyof TasteExclusions

export const NO_EXCLUSIONS: TasteExclusions = { artists: [], albums: [], tracks: [], playlists: [] }

/** Whether a track counts for the taste profile: not left out itself, nor its album, artists or a playlist it is on. */
export function countsForTaste(track: BaseItemDto, exclusions: TasteExclusions, playlistTracks: ReadonlySet<string>) {
  if (track.Id && (exclusions.tracks.includes(track.Id) || playlistTracks.has(track.Id))) return false
  if (track.AlbumId && exclusions.albums.includes(track.AlbumId)) return false
  const artists = [...(track.ArtistItems ?? []), ...(track.AlbumArtists ?? [])]
  return !artists.some((artist) => artist.Id && exclusions.artists.includes(artist.Id))
}

export const NO_FEEDBACK: TasteFeedback = { liked: [], disliked: [] }

export type Feeling = 'liked' | 'disliked'

/**
 * Songs liked or disliked for the taste profile: a liked one (and its artist) comes up more in mixes and radios, a
 * disliked one less, but neither is left out (that is what excluding is for). A song is liked or disliked, not both.
 * Kept with the account; the server makes the mixes again when this changes.
 */
export function useTasteFeedback() {
  const { settings, update } = useLocalSettings()
  const feedback = { ...NO_FEEDBACK, ...settings.tasteFeedback }
  const feelingOf = (id: string | null | undefined): Feeling | null =>
    !id ? null : feedback.liked.includes(id) ? 'liked' : feedback.disliked.includes(id) ? 'disliked' : null
  /** Says it (or takes it back, when it was already said). */
  const toggle = (feeling: Feeling, id: string) => {
    const was = feelingOf(id)
    const liked = feedback.liked.filter((entry) => entry !== id)
    const disliked = feedback.disliked.filter((entry) => entry !== id)
    if (was !== feeling) (feeling === 'liked' ? liked : disliked).push(id)
    update({ tasteFeedback: { liked, disliked } })
  }
  return { feedback, feelingOf, toggle }
}

/** The user's exclusions, and changing them. */
export function useTasteExclusions() {
  const { settings, update } = useLocalSettings()
  const exclusions = { ...NO_EXCLUSIONS, ...settings.tasteExclusions }
  const isExcluded = (kind: TasteKind, id: string | null | undefined) => !!id && exclusions[kind].includes(id)
  const toggle = (kind: TasteKind, id: string) =>
    update({ tasteExclusions: { ...exclusions, [kind]: isExcluded(kind, id) ? exclusions[kind].filter((entry) => entry !== id) : [...exclusions[kind], id] } })
  return { exclusions, isExcluded, toggle }
}

/**
 * Whether a track counts for the taste profile (see countsForTaste), with the songs of left-out playlists loaded.
 * Queries built from the profile read it when they build and leave the exclusions out of their keys: leaving something
 * out changes what is suggested from the next regular build on, not at once.
 */
export function useTasteFilter() {
  const { api, session } = useAuthedSession()
  const { exclusions } = useTasteExclusions()
  const playlists = useQuery({
    queryKey: ['taste-playlist-tracks', session.userId, exclusions.playlists],
    enabled: exclusions.playlists.length > 0,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const lists = await Promise.all(
        exclusions.playlists.map(async (id) => (await getLibraryApi(api).getItems({ userId: session.userId, parentId: id, enableImages: false })).data.Items ?? []),
      )
      return new Set(lists.flat().map((track) => track.Id!).filter(Boolean))
    },
  })
  const playlistTracks = playlists.data ?? EMPTY
  const counts = (track: BaseItemDto) => countsForTaste(track, exclusions, playlistTracks)
  return {
    counts,
    exclusions,
    /** Ready once the left-out playlists' songs are known. */
    ready: !exclusions.playlists.length || playlists.isFetched,
  }
}

const EMPTY: ReadonlySet<string> = new Set()

const messages = defineMessages({
  de: {
    exclude: 'Aus Geschmacksprofil ausschließen',
    include: 'Wieder ins Geschmacksprofil aufnehmen',
    like: 'Mag ich: mehr davon',
    unlike: '„Mag ich“ zurücknehmen',
    dislike: 'Mag ich nicht: weniger davon',
    undislike: '„Mag ich nicht“ zurücknehmen',
  },
  en: {
    exclude: 'Exclude from your taste profile',
    include: 'Include in your taste profile again',
    like: 'I like this: more like it',
    unlike: 'Take back "I like this"',
    dislike: "I don't like this: less like it",
    undislike: 'Take back "I don\'t like this"',
  },
})

/** The menu entries that like or dislike a song for the mixes and radios (or take that back). */
export function FeedbackMenuItems({ id }: { id: string | null | undefined }) {
  const t = useMessages(messages)
  const { feelingOf, toggle } = useTasteFeedback()
  if (!id) return null
  const feeling = feelingOf(id)
  return (
    <>
      <DropdownMenuItem onClick={() => toggle('liked', id)}>
        {feeling === 'liked' ? <IconThumbUpFilled /> : <IconThumbUp />} {feeling === 'liked' ? t.unlike : t.like}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => toggle('disliked', id)}>
        {feeling === 'disliked' ? <IconThumbDownFilled /> : <IconThumbDown />} {feeling === 'disliked' ? t.undislike : t.dislike}
      </DropdownMenuItem>
    </>
  )
}

const buttonMessages = defineMessages({
  de: { like: 'Mag ich', dislike: 'Mag ich nicht' },
  en: { like: 'I like this', dislike: "I don't like this" },
})

/** Thumbs up and down beside what plays (the player), for the mixes and radios. */
export function FeedbackButtons({ id, className = '' }: { id: string | null | undefined; className?: string }) {
  const t = useMessages(buttonMessages)
  const { feelingOf, toggle } = useTasteFeedback()
  if (!id) return null
  const feeling = feelingOf(id)
  const button = 'grid size-9 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground'
  return (
    <div className={`flex items-center ${className}`}>
      <button type="button" aria-label={t.dislike} title={t.dislike} aria-pressed={feeling === 'disliked'} onClick={() => toggle('disliked', id)} className={button}>
        {feeling === 'disliked' ? <IconThumbDownFilled className="size-5 text-foreground" /> : <IconThumbDown className="size-5" />}
      </button>
      <button type="button" aria-label={t.like} title={t.like} aria-pressed={feeling === 'liked'} onClick={() => toggle('liked', id)} className={button}>
        {feeling === 'liked' ? <IconThumbUpFilled className="size-5 text-listen" /> : <IconThumbUp className="size-5" />}
      </button>
    </div>
  )
}

/** The menu entry that leaves something out of the taste profile, or takes it back in. */
export function TasteMenuItem({ kind, id }: { kind: TasteKind; id: string | null | undefined }) {
  const t = useMessages(messages)
  const { isExcluded, toggle } = useTasteExclusions()
  if (!id) return null
  const excluded = isExcluded(kind, id)
  return (
    <DropdownMenuItem onClick={() => toggle(kind, id)}>
      {excluded ? <IconUserCheck /> : <IconUserX />} {excluded ? t.include : t.exclude}
    </DropdownMenuItem>
  )
}

const listMessages = defineMessages({
  de: {
    title: 'Geschmacksprofil',
    description:
      'Was du hier ausschließt, zählt nicht für deine Mixe, Radios und „Deine Künstler“, auch wenn du es oft hörst. Ausschließen geht im Menü (…) eines Songs, Albums, Künstlers oder einer Playlist.',
    empty: 'Nichts ausgeschlossen.',
    remove: (name: string) => `${name} wieder aufnehmen`,
    artists: 'Künstler*in',
    albums: 'Album',
    tracks: 'Song',
    playlists: 'Playlist',
  },
  en: {
    title: 'Taste profile',
    description:
      "What you exclude here doesn't count for your mixes, radios and \"your artists\", however often you play it. Exclude things from the menu (…) of a song, album, artist or playlist.",
    empty: 'Nothing excluded.',
    remove: (name: string) => `Include ${name} again`,
    artists: 'Artist',
    albums: 'Album',
    tracks: 'Song',
    playlists: 'Playlist',
  },
})

function ExcludedRow({ kind, id }: { kind: TasteKind; id: string }) {
  const t = useMessages(listMessages)
  const { toggle } = useTasteExclusions()
  const item = useItem(id).data
  const name = item?.Name ?? '…'
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="truncate text-xs text-muted-foreground">{[t[kind], kind !== 'artists' ? item?.AlbumArtist : undefined].filter(Boolean).join(' · ')}</p>
      </div>
      <button
        type="button"
        aria-label={t.remove(name)}
        title={t.remove(name)}
        onClick={() => toggle(kind, id)}
        className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <IconX className="size-4" />
      </button>
    </div>
  )
}

/** The settings section listing what is left out of the taste profile, each to take back in. */
export function TasteExclusionsSection() {
  const t = useMessages(listMessages)
  const { exclusions } = useTasteExclusions()
  const entries = (Object.keys(exclusions) as TasteKind[]).flatMap((kind) => exclusions[kind].map((id) => ({ kind, id })))
  return (
    <Section anchor="taste" title={t.title} description={t.description} scope="account">
      {entries.length ? entries.map(({ kind, id }) => <ExcludedRow key={`${kind}:${id}`} kind={kind} id={id} />) : <p className="p-4 text-sm text-muted-foreground">{t.empty}</p>}
    </Section>
  )
}

const feedbackListMessages = defineMessages({
  de: {
    title: 'Mag ich / Mag ich nicht',
    description:
      'Songs, die du magst, und ihre Künstler*innen kommen in Mixen und Radios öfter, Songs, die du nicht magst, seltener (aber nicht nie: dafür gibt es Ausschließen). Ändern geht im Menü (…) eines Songs und im Player.',
    empty: 'Noch nichts gesagt.',
    liked: 'Mag ich',
    disliked: 'Mag ich nicht',
    remove: (name: string) => `${name}: zurücknehmen`,
  },
  en: {
    title: 'Liked and disliked',
    description:
      "Songs you like, and their artists, come up more in mixes and radios; songs you don't like, less (but not never: that is what excluding is for). Change it from a song's menu (…) or in the player.",
    empty: 'Nothing said yet.',
    liked: 'I like this',
    disliked: "I don't like this",
    remove: (name: string) => `${name}: take back`,
  },
})

function FeedbackRow({ feeling, id }: { feeling: Feeling; id: string }) {
  const t = useMessages(feedbackListMessages)
  const { toggle } = useTasteFeedback()
  const item = useItem(id).data
  const name = item?.Name ?? '…'
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      {feeling === 'liked' ? <IconThumbUpFilled className="size-4 shrink-0 text-listen" /> : <IconThumbDownFilled className="size-4 shrink-0 text-muted-foreground" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="truncate text-xs text-muted-foreground">{[t[feeling], item?.AlbumArtist].filter(Boolean).join(' · ')}</p>
      </div>
      <button
        type="button"
        aria-label={t.remove(name)}
        title={t.remove(name)}
        onClick={() => toggle(feeling, id)}
        className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <IconX className="size-4" />
      </button>
    </div>
  )
}

/** The settings section listing liked and disliked songs, each to take back. */
export function TasteFeedbackSection() {
  const t = useMessages(feedbackListMessages)
  const { feedback } = useTasteFeedback()
  const entries = [...feedback.liked.map((id) => ({ feeling: 'liked' as const, id })), ...feedback.disliked.map((id) => ({ feeling: 'disliked' as const, id }))]
  return (
    <Section anchor="taste-feedback" title={t.title} description={t.description} scope="account">
      {entries.length ? entries.map(({ feeling, id }) => <FeedbackRow key={`${feeling}:${id}`} feeling={feeling} id={id} />) : <p className="p-4 text-sm text-muted-foreground">{t.empty}</p>}
    </Section>
  )
}
