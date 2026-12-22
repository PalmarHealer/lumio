import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { mayRecommend, parseRecommendation } from './recommendations.ts'
import { MEDIA } from './reviews.ts'
import { Store } from './store.ts'

const A = 'a'.repeat(32)
const B = 'b'.repeat(32)

test('who may recommend', () => {
  // recipientFollowsSender, senderFollowsRecipient
  assert.ok(mayRecommend('everyone', false, false))
  assert.ok(mayRecommend('following', true, false))
  assert.ok(!mayRecommend('following', false, true))
  assert.ok(!mayRecommend('friends', true, false))
  assert.ok(mayRecommend('friends', true, true))
  assert.ok(!mayRecommend('nobody', true, true))
})

test('input', () => {
  assert.equal(parseRecommendation({ media: 'movie:1', title: 'X', to: [] }, MEDIA), null)
  assert.equal(parseRecommendation({ media: 'person:1', title: 'X', to: [A] }, MEDIA), null)
  assert.equal(parseRecommendation({ media: 'movie:1', title: 'X', to: [A], note: 'x'.repeat(501) }, MEDIA), null)
  assert.deepEqual(parseRecommendation({ media: 'movie:1', title: ' X ', to: [A, A, 'nope'], note: ' watch it ' }, MEDIA)?.to, [A])
})

const dir = mkdtempSync(join(tmpdir(), 'lumio-recommendations-'))
after(() => {
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {}
})

test('store: once per title and person; sending again brings it back', () => {
  const store = new Store(dir)
  assert.equal(store.privacy(B).recommendFrom, 'following')
  const input = { media: 'movie:949', title: 'Heat', year: 1995, poster: null, itemId: null, note: 'Watch it!' }
  const first = store.recommend(A, B, input)
  store.setRecommendationDismissed(first.id, true)
  assert.equal(store.recommendationsFor(B).length, 0)
  assert.equal(store.recommendationsFor(B, true).length, 1)
  const again = store.recommend(A, B, { ...input, note: 'Really!' })
  assert.equal(again.id, first.id)
  assert.equal(again.note, 'Really!')
  assert.equal(store.recommendationsFor(B).length, 1)
  assert.equal(store.recommendationsBy(A).length, 1)
  assert.equal(store.recommendationsOfMedia(A, 'movie:949').length, 1)
  store.deleteRecommendation(first.id)
  assert.equal(store.recommendationsFor(B, true).length, 0)
})
