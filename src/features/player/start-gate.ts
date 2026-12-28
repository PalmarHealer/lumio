/**
 * When the player may tell Jellyfin (and friends) about a playback, and which position counts.
 *
 * Nothing is reported before the element really plays: a tab the browser never showed defers its media (the element
 * sits at 0 without loading), and autoplay may be blocked until a click. Reporting then would show someone watching for
 * hours and, worse, report position 0 as their resume point. Likewise the element's clock only counts once it has
 * reached the start position (a slow start, a failed seek), unless the user (or the group) chose a new position, or
 * the start lies beyond the stream.
 */
export interface StartGate {
  /** The element plays for real (its 'playing' event). True the first time: the playback has started. */
  playing(): boolean
  /** The element's position moved (timeupdate, a seek before playback): the start counts as reached within the tolerance. */
  at(elementTicks: number): void
  /**
   * A seek finished. One the user or the group asked for is a position chosen on purpose; the stream's own (a player
   * jumping a gap, the start position) only counts when it lands at the start.
   */
  seeked(elementTicks: number, chosen?: boolean): void
  /** The stream's length: a start beyond it (an item watched to its end) can't be reached, so its own clock counts. */
  duration(durationTicks: number): void
  /** The position to report and resume from: the element's once the start is reached, else the start itself. */
  position(elementTicks: number): number
  readonly started: boolean
  readonly reached: boolean
  /** Progress (and pauses) go out only for a started playback whose start was reached. */
  readonly canReportProgress: boolean
  /** A stop only for a started playback: one that never played leaves the resume point alone. */
  readonly canReportStop: boolean
}

export function createStartGate({ startTicks, offsetTicks, toleranceTicks }: { startTicks: number; offsetTicks: number; toleranceTicks: number }): StartGate {
  let started = false
  // A stream that begins at the start position itself (a transcode cut from there) is at the start from the outset.
  let reached = offsetTicks === startTicks
  const at = (elementTicks: number) => {
    if (!reached && Math.abs(elementTicks - startTicks) < toleranceTicks) reached = true
  }
  return {
    playing() {
      if (started) return false
      started = true
      return true
    },
    at,
    seeked(elementTicks, chosen = false) {
      if (chosen) reached = true
      else at(elementTicks)
    },
    duration(durationTicks) {
      if (!reached && durationTicks > 0 && startTicks - offsetTicks >= durationTicks) reached = true
    },
    position(elementTicks) {
      return reached ? elementTicks : startTicks
    },
    get started() {
      return started
    },
    get reached() {
      return reached
    },
    get canReportProgress() {
      return started && reached
    },
    get canReportStop() {
      return started
    },
  }
}
