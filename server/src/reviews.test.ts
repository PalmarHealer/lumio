import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { MEDIA, canSeeReviews, parseReviewInput, redactedText, redactionsFromRanges, relocateRedactions, reviewView } from './reviews.ts'
import { Store } from './store.ts'

const input = (text: string, rating: number | null = 8) => parseReviewInput({ title: 'Heat', year: 1995, rating, text })!

test('media keys', () => {
  assert.ok(MEDIA.test('movie:949'))
  assert.ok(MEDIA.test('tv:1396'))
  assert.ok(MEDIA.test('jf:0123456789abcdef0123456789abcdef'))
  assert.ok(!MEDIA.test('movie:abc'))
  assert.ok(!MEDIA.test('person:1'))
})

test('input needs a title and a rating or words', () => {
  assert.equal(parseReviewInput({ title: '', rating: 5 }), null)
  assert.equal(parseReviewInput({ title: 'Heat' }), null)
  assert.equal(parseReviewInput({ title: 'Heat', rating: 11 }), null)
  assert.equal(parseReviewInput({ title: 'Heat', rating: 2.5 }), null)
  assert.equal(parseReviewInput({ title: 'Heat', poster: 'https://evil/x.jpg', rating: 4 })?.poster, null)
  assert.deepEqual(parseReviewInput({ title: 'Heat', text: ' great\r\n ' }), { title: 'Heat', year: null, poster: null, itemId: null, rating: null, text: 'great', spoiler: false })
})

test('visibility', () => {
  assert.ok(canSeeReviews('public', false, false))
  assert.ok(!canSeeReviews('friends', false, false))
  assert.ok(canSeeReviews('friends', false, true))
  assert.ok(!canSeeReviews('private', false, true))
  assert.ok(canSeeReviews('private', true, false))
})

test('administrators can only black out what the author wrote', () => {
  const text = 'A great film, the director is an idiot.'
  const redactions = redactionsFromRanges(text, [{ start: 30, end: 38 }], [], [])!
  assert.deepEqual(redactions, [{ start: 30, end: 38, text: 'an idiot' }])
  assert.equal(redactedText(text, redactions), 'A great film, the director is ████████.')
  // Out of the text, reversed or not numbers: refused.
  assert.equal(redactionsFromRanges(text, [{ start: 30, end: 99 }], [], []), null)
  assert.equal(redactionsFromRanges(text, [{ start: 5, end: 2 }], [], []), null)
  assert.equal(redactionsFromRanges(text, [{ start: 'a', end: 2 }], [], []), null)
  // Overlapping stretches become one.
  assert.deepEqual(redactionsFromRanges(text, [{ start: 2, end: 7 }, { start: 5, end: 12 }], [], []), [{ start: 2, end: 12, text: 'great film' }])
  // Dormant words are kept only as they were; new words can't be smuggled in that way.
  const previous = [{ start: -1, end: -1, text: 'secret' }]
  assert.deepEqual(redactionsFromRanges(text, [], ['secret', 'invented'], previous), previous)
})

test('others never get the blacked-out words', () => {
  const row = {
    id: 'x', userId: 'a', media: 'movie:1', title: 'T', year: null, poster: null, itemId: null, rating: 7, text: 'nice but stupid ending', spoiler: false,
    created: 0, updated: 0, redactions: [{ start: 9, end: 15, text: 'stupid' }], removedAt: null, removedBy: null, moderatedAt: 1,
  }
  const person = { id: 'a', name: 'A', imageTag: null }
  const other = reviewView(row, person, 'other')
  assert.ok(!other.text.includes('stupid'))
  assert.equal(other.dormant, undefined)
  assert.equal(other.removed, undefined)
  assert.equal(reviewView(row, person, 'author').text, row.text)
})

test('redactions follow the words when the author edits', () => {
  const before = [{ start: 4, end: 10, text: 'stupid' }]
  // Moved by an insertion.
  assert.deepEqual(relocateRedactions('Not so stupid at all', before), [{ start: 7, end: 13, text: 'stupid' }])
  // Taken out: dormant, and back when written again.
  const gone = relocateRedactions('Not at all', before)
  assert.deepEqual(gone, [{ start: -1, end: -1, text: 'stupid' }])
  assert.deepEqual(relocateRedactions('stupid again', gone), [{ start: 0, end: 6, text: 'stupid' }])
})

const dir = mkdtempSync(join(tmpdir(), 'lumio-reviews-'))
// The database stays open until the process ends (Windows won't delete it before); a leftover temp folder is harmless.
after(() => {
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {}
})

test('store: one review per person and title, moderation survives edits', () => {
  const store = new Store(dir)
  store.upsertPerson({ id: 'a', name: 'Ann', imageTag: null })
  store.upsertPerson({ id: 'b', name: 'Ben', imageTag: null })
  const first = store.putReview('a', 'movie:949', input('Loved it, the ending is dumb'))
  const again = store.putReview('a', 'movie:949', input('Loved it, the ending is dumb!', 9))
  assert.equal(first.id, again.id)
  assert.equal(store.reviewsOfMedia('movie:949').length, 1)

  store.setReviewRedactions(again.id, redactionsFromRanges(again.text, [{ start: 24, end: 28 }], [], [])!, 'admin')
  const edited = store.putReview('a', 'movie:949', input('Honestly: loved it, the ending is dumb!', 9))
  assert.deepEqual(edited.redactions, [{ start: 34, end: 38, text: 'dumb' }])

  store.setReviewRemoved(edited.id, true, 'admin')
  assert.equal(store.reviewsOfMedia('movie:949').length, 0)
  assert.equal(store.reviewsOf('a', true).length, 1)
  assert.equal(store.reviewsOf('a', false).length, 0)
  assert.equal(store.reviewsForModeration('', 'hidden', 0, 50).total, 1)

  // People who keep theirs private aren't listed for moderation.
  store.putReview('b', 'tv:1396', input('fine'))
  assert.equal(store.reviewsForModeration('fine', 'all', 0, 50).total, 1)
  store.setPrivacy('b', { reviews: 'private' })
  assert.equal(store.reviewsForModeration('fine', 'all', 0, 50).total, 0)

  assert.equal(store.deleteReviews('a', ['movie:949', 'movie:1']), 1)
})

test('store: the feed pages through reviews changed in the same millisecond', (t) => {
  const store = new Store(dir)
  t.mock.method(Date, 'now', () => 1_000)
  for (let i = 1; i <= 5; i++) store.putReview('feed', `movie:${i}00`, input(`number ${i}`))
  const seen: string[] = []
  let before = Number.MAX_SAFE_INTEGER
  let beforeId = ''
  for (;;) {
    const page = store.reviewsBy(['feed'], before, beforeId, 2)
    if (!page.length) break
    seen.push(...page.map((row) => row.media))
    before = page[page.length - 1]!.updated
    beforeId = page[page.length - 1]!.id
  }
  assert.equal(seen.length, 5)
  assert.equal(new Set(seen).size, 5)
})
