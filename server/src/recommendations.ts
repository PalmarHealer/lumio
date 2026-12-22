/**
 * Recommendations: someone suggests a film or series (in the library or not, named like reviews: `movie:603`, `tv:1396`,
 * `jf:<id>`) to people on the server, with a note if they like. The person it is for sees it on the title's page and,
 * for titles in the library, on their home screen (a row, and the showcase at the top if they want).
 *
 * Who may recommend something to someone is that person's choice (privacy setting `recommendFrom`): everyone on the
 * server, the people they follow (the default, so strangers can't fill their home screen), friends (following each
 * other), or nobody. A recommendation is sent once per title and person; the recipient can put it away, the sender
 * can take it back.
 */

export type RecommendFrom = 'everyone' | 'following' | 'friends' | 'nobody'
export const RECOMMEND_FROM: RecommendFrom[] = ['everyone', 'following', 'friends', 'nobody']

/** Longest note with a recommendation. */
export const NOTE_LIMIT = 500
/** Most people one recommendation goes to at once. */
export const MAX_RECIPIENTS = 50

/** Whether a sender may recommend something to someone whose setting is `from`. */
export function mayRecommend(from: RecommendFrom, recipientFollowsSender: boolean, senderFollowsRecipient: boolean) {
  if (from === 'everyone') return true
  if (from === 'following') return recipientFollowsSender
  if (from === 'friends') return recipientFollowsSender && senderFollowsRecipient
  return false
}

export interface RecommendationRow {
  id: string
  fromUser: string
  toUser: string
  media: string
  title: string
  year: number | null
  poster: string | null
  itemId: string | null
  note: string
  created: number
  dismissedAt: number | null
}

export interface RecommendationInput {
  media: string
  title: string
  year: number | null
  poster: string | null
  itemId: string | null
  note: string
  to: string[]
}

/** Checks what the app sent; null when it isn't a recommendation. */
export function parseRecommendation(body: unknown, mediaPattern: RegExp): RecommendationInput | null {
  if (!body || typeof body !== 'object') return null
  const given = body as Record<string, unknown>
  const media = typeof given.media === 'string' && mediaPattern.test(given.media) ? given.media : null
  const title = typeof given.title === 'string' ? given.title.trim().slice(0, 300) : ''
  if (!media || !title) return null
  const to = Array.isArray(given.to) ? [...new Set(given.to.filter((id): id is string => typeof id === 'string' && /^[0-9a-f-]{32,36}$/i.test(id)))] : []
  if (!to.length || to.length > MAX_RECIPIENTS) return null
  const note = typeof given.note === 'string' ? given.note.replace(/\r\n?/g, '\n').trim() : ''
  if (note.length > NOTE_LIMIT) return null
  return {
    media,
    title,
    year: Number.isInteger(given.year) && (given.year as number) > 1800 && (given.year as number) < 3000 ? (given.year as number) : null,
    poster: typeof given.poster === 'string' && /^\/[\w.-]{1,100}\.(jpg|jpeg|png|webp)$/i.test(given.poster) ? given.poster : null,
    itemId: typeof given.itemId === 'string' && /^[0-9a-f]{32}$/i.test(given.itemId) ? given.itemId.toLowerCase() : null,
    note,
    to,
  }
}
