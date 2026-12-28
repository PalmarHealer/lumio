// What the player may report, and from which position: nothing before real playback, the element's clock only once
// the start was reached (or a seek chose a new position). Run: pnpm test:player
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStartGate } from '../start-gate.ts'

const S = 10_000_000 // one second in ticks
const TOLERANCE = 10 * S
const gate = (startSeconds: number, offsetSeconds = 0) => createStartGate({ startTicks: startSeconds * S, offsetTicks: offsetSeconds * S, toleranceTicks: TOLERANCE })

test('a tab the browser never showed: nothing to report, the resume point stays', () => {
  const g = gate(600)
  // The element sits at 0 without data, for hours.
  for (let i = 0; i < 100; i++) g.at(0)
  assert.equal(g.started, false)
  assert.equal(g.canReportProgress, false)
  assert.equal(g.canReportStop, false)
  assert.equal(g.position(0), 600 * S)
})

test('from the beginning, never shown: still nothing, though the start (0) counts as reached', () => {
  const g = gate(0)
  assert.equal(g.reached, true)
  assert.equal(g.canReportProgress, false)
  assert.equal(g.canReportStop, false)
})

test('autoplay blocked: nothing until the click, then the start and progress from the resume point', () => {
  const g = gate(600)
  g.at(600 * S) // seeked to the start on loadedmetadata, still paused
  assert.equal(g.canReportProgress, false)
  assert.equal(g.playing(), true) // the click: it plays
  assert.equal(g.playing(), false) // only the first counts as the start
  g.at(601 * S)
  assert.equal(g.canReportProgress, true)
  assert.equal(g.position(601 * S), 601 * S)
})

test('resume where the seek failed: playing from 0 reports nothing, and a stop keeps the resume point', () => {
  const g = gate(600)
  g.playing()
  for (let t = 0; t < 120; t += 10) g.at(t * S)
  assert.equal(g.canReportProgress, false)
  assert.equal(g.canReportStop, true)
  assert.equal(g.position(110 * S), 600 * S)
})

test('a slow start reaches the start position later and then reports from there', () => {
  const g = gate(600)
  g.playing()
  g.at(0)
  assert.equal(g.canReportProgress, false)
  g.at(595 * S) // a keyframe a little before
  assert.equal(g.canReportProgress, true)
  assert.equal(g.position(596 * S), 596 * S)
})

test('a seek the user asked for after playback began is a position chosen on purpose', () => {
  const g = gate(600)
  g.playing()
  g.at(0) // the seek to the start failed
  g.seeked(30 * S, true) // the user (or the group) moves somewhere
  assert.equal(g.canReportProgress, true)
  assert.equal(g.position(31 * S), 31 * S)
})

test("the stream's own seeks (a gap jumped) don't count as chosen", () => {
  const g = gate(600)
  g.playing()
  g.seeked(2 * S) // hls.js skipping a hole near 0
  assert.equal(g.canReportProgress, false)
  assert.equal(g.position(3 * S), 600 * S)
  g.seeked(600 * S) // or its own seek to the start position
  assert.equal(g.canReportProgress, true)
})

test('a position chosen before playback (scrubbed while autoplay was blocked) counts too', () => {
  const g = gate(600)
  g.seeked(1200 * S, true)
  assert.equal(g.reached, true)
  assert.equal(g.canReportProgress, false) // still nothing before it plays
  g.playing()
  assert.equal(g.position(1201 * S), 1201 * S)
})

test('a seek before playback only counts when it lands at the start', () => {
  const g = gate(600)
  g.seeked(0)
  assert.equal(g.reached, false)
  g.seeked(600 * S)
  assert.equal(g.reached, true)
})

test('a start beyond the stream (watched to its end) trusts the element', () => {
  const g = gate(3000)
  g.duration(2500 * S)
  assert.equal(g.reached, true)
  const h = gate(600)
  h.duration(2500 * S)
  assert.equal(h.reached, false)
  h.duration(0) // unknown length
  assert.equal(h.reached, false)
})

test('a transcode cut from the start position is at the start from the outset', () => {
  const g = gate(600, 600)
  assert.equal(g.reached, true)
  assert.equal(g.canReportProgress, false)
  g.playing()
  assert.equal(g.canReportProgress, true)
  assert.equal(g.position(605 * S), 605 * S)
})

test('quitting before the first frame reports no stop', () => {
  const g = gate(600)
  g.at(600 * S)
  assert.equal(g.canReportStop, false)
})
