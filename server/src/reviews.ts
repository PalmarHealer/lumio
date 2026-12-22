/**
 * Reviews: people rate and write about films and series, in the library or not (any title TMDb knows). A review belongs
 * to one person and one title; each person has at most one per title.
 *
 * Who sees what:
 * - The author's list of reviews is public by default; they can limit it to friends (people who follow each other) or
 *   keep it private (privacy setting `reviews`). That applies to their list on their profile and to the feed.
 * - On a title's page, the reviews of people the viewer follows show, when their setting lets the viewer see them.
 *
 * Moderation: administrators can only take away, never put words in someone's mouth. They hide a review as a whole
 * (the author still sees it, marked) or delete it, and they black out parts of its text: a redaction names a stretch
 * of the author's own text by position, the server reads the words from the text itself, and the blacked-out words
 * never leave the server for anyone but the author and administrators. When the author changes the text afterwards,
 * each redaction follows its words to where they are now; words that are gone stay on the list (dormant), so writing
 * them in again blacks them out again.
 */

export type Media = string

/** Films and series by their TMDb id (`movie:603`, `tv:1396`), or a library item TMDb doesn't know (`jf:<id>`). */
export const MEDIA = /^(movie|tv):\d{1,10}$|^jf:[0-9a-f]{32}$/

export type ReviewVisibility = 'public' | 'friends' | 'private'
export const REVIEW_VISIBILITIES: ReviewVisibility[] = ['public', 'friends', 'private']

/** Longest text of a review. */
export const REVIEW_TEXT_LIMIT = 5000

export interface Redaction {
  /** Where the words are now (by UTF-16 position, as in JavaScript), or -1 while the author's text doesn't hold them. */
  start: number
  end: number
  /** The words themselves (kept to find them again after the author edits). */
  text: string
}

export interface ReviewRow {
  id: string
  userId: string
  media: Media
  title: string
  year: number | null
  /** TMDb's poster path (`/abc.jpg`), for titles outside the library. */
  poster: string | null
  /** The library item, when the title is in Jellyfin. */
  itemId: string | null
  /** 1–10 (half stars), or none. */
  rating: number | null
  text: string
  spoiler: boolean
  created: number
  updated: number
  redactions: Redaction[]
  removedAt: number | null
  removedBy: string | null
  moderatedAt: number | null
}

/** What the author hands in. */
export interface ReviewInput {
  title: string
  year: number | null
  poster: string | null
  itemId: string | null
  rating: number | null
  text: string
  spoiler: boolean
}

/** Checks what the app sent for a review; null when it isn't one. */
export function parseReviewInput(body: unknown): ReviewInput | null {
  if (!body || typeof body !== 'object') return null
  const given = body as Record<string, unknown>
  const title = typeof given.title === 'string' ? given.title.trim().slice(0, 300) : ''
  if (!title) return null
  const year = Number.isInteger(given.year) && (given.year as number) > 1800 && (given.year as number) < 3000 ? (given.year as number) : null
  const poster = typeof given.poster === 'string' && /^\/[\w.-]{1,100}\.(jpg|jpeg|png|webp)$/i.test(given.poster) ? given.poster : null
  const itemId = typeof given.itemId === 'string' && /^[0-9a-f]{32}$/i.test(given.itemId) ? given.itemId.toLowerCase() : null
  const rating = given.rating === null || given.rating === undefined ? null : Number(given.rating)
  if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 10)) return null
  const text = typeof given.text === 'string' ? given.text.replace(/\r\n?/g, '\n').trim() : ''
  if (text.length > REVIEW_TEXT_LIMIT) return null
  // A review says something: a rating, some words, or both.
  if (rating === null && !text) return null
  return { title, year, poster, itemId, rating, text, spoiler: given.spoiler === true }
}

/** Overlapping or touching stretches as one, in order. */
function merge(ranges: Array<{ start: number; end: number }>) {
  const sorted = [...ranges].sort((a, b) => a.start - b.start)
  const result: Array<{ start: number; end: number }> = []
  for (const range of sorted) {
    const last = result[result.length - 1]
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end)
    else result.push({ ...range })
  }
  return result
}

/**
 * The redactions an administrator asks for: stretches of the text as it is now. The words come from the text itself,
 * so a redaction can never add anything. Dormant ones (words the author took out) stay only where the administrator
 * keeps them, and only as they were.
 */
export function redactionsFromRanges(text: string, ranges: unknown, keepDormant: unknown, previous: Redaction[]): Redaction[] | null {
  if (!Array.isArray(ranges) || ranges.length > 200) return null
  const valid: Array<{ start: number; end: number }> = []
  for (const range of ranges) {
    const start = Number((range as Record<string, unknown>)?.start)
    const end = Number((range as Record<string, unknown>)?.end)
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > text.length || end <= start) return null
    valid.push({ start, end })
  }
  const active = merge(valid).map(({ start, end }) => ({ start, end, text: text.slice(start, end) })).filter((range) => range.text.trim())
  const kept = Array.isArray(keepDormant) ? new Set(keepDormant.filter((entry): entry is string => typeof entry === 'string')) : new Set<string>()
  const dormant = previous.filter((redaction) => redaction.start < 0 && kept.has(redaction.text))
  return [...active, ...dormant]
}

/**
 * After the author changed the text: each redaction moves to its words' nearest place in the new text (not overlapping
 * another one), or goes dormant while the words are gone; dormant ones come back when the words appear again.
 */
export function relocateRedactions(text: string, redactions: Redaction[]): Redaction[] {
  const taken: Array<{ start: number; end: number }> = []
  const overlaps = (start: number, end: number) => taken.some((range) => start < range.end && end > range.start)
  // Those still in place first, so they keep their spot.
  const order = [...redactions].sort((a, b) => Number(text.slice(b.start, b.end) === b.text && b.start >= 0) - Number(text.slice(a.start, a.end) === a.text && a.start >= 0))
  const result: Redaction[] = []
  for (const redaction of order) {
    let best = -1
    if (redaction.start >= 0 && text.slice(redaction.start, redaction.end) === redaction.text && !overlaps(redaction.start, redaction.end)) best = redaction.start
    else {
      const near = Math.max(0, redaction.start)
      for (let at = text.indexOf(redaction.text); at >= 0; at = text.indexOf(redaction.text, at + 1)) {
        if (overlaps(at, at + redaction.text.length)) continue
        if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at
      }
    }
    if (best >= 0) {
      taken.push({ start: best, end: best + redaction.text.length })
      result.push({ start: best, end: best + redaction.text.length, text: redaction.text })
    } else result.push({ start: -1, end: -1, text: redaction.text })
  }
  return result
}

/** The blacked-out stretches currently in the text. */
export function activeRedactions(redactions: Redaction[]) {
  return redactions.filter((redaction) => redaction.start >= 0).map(({ start, end }) => ({ start, end })).sort((a, b) => a.start - b.start)
}

/** The text as others see it: blacked-out words replaced by blocks of the same length (they never leave the server). */
export function redactedText(text: string, redactions: Redaction[]) {
  let result = text
  for (const { start, end } of activeRedactions(redactions)) result = result.slice(0, start) + '█'.repeat(end - start) + result.slice(end)
  return result
}

/** Whether `viewer` may see the reviews of someone whose setting is `visibility`. */
export function canSeeReviews(visibility: ReviewVisibility, own: boolean, friends: boolean) {
  if (own) return true
  if (visibility === 'public') return true
  if (visibility === 'friends') return friends
  return false
}

export interface ReviewPerson {
  id: string
  name: string
  imageTag: string | null
}

/** A review as the app gets it; `as` decides how much of the text and the moderation it holds. */
export function reviewView(row: ReviewRow, author: ReviewPerson, as: 'author' | 'admin' | 'other') {
  const full = as !== 'other'
  return {
    id: row.id,
    user: author,
    media: row.media,
    title: row.title,
    year: row.year,
    poster: row.poster,
    itemId: row.itemId,
    rating: row.rating,
    text: full ? row.text : redactedText(row.text, row.redactions),
    spoiler: row.spoiler,
    created: row.created,
    updated: row.updated,
    /** The blacked-out stretches of `text`. */
    redacted: activeRedactions(row.redactions),
    /** Words an administrator blacked out that aren't in the text right now (author and administrators only). */
    dormant: full ? row.redactions.filter((redaction) => redaction.start < 0).map((redaction) => redaction.text) : undefined,
    moderated: row.redactions.length > 0 || row.moderatedAt !== null,
    removed: full ? row.removedAt !== null : undefined,
  }
}

export type ReviewView = ReturnType<typeof reviewView>
