import { IconPlayerPlay } from '@tabler/icons-react'
import { useEffect, useEffectEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useMessages } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { upNextMessages } from './messages'

/** How long the "next episode" button counts down before it plays the next episode by itself. */
const COUNTDOWN_MS = 5000
const TICK_MS = 100

interface UpNextProps {
  /** Autoplay is on: count down and go on by itself. Off, the button only waits for a click. */
  countdown: boolean
  /** The countdown holds while the credits are paused (not once the episode has ended: then it is paused for good). */
  hold: boolean
  /** The episode has ended (no credits left to watch): the way out is "cancel", not "watch credits". */
  ended: boolean
  /** Not shown (the app's picture in picture), while the countdown goes on. */
  hidden?: boolean
  onPlay: () => void
  onDismiss: () => void
}

/**
 * "Next episode", as streaming services have it: over the credits (or once the episode has ended), a button that fills
 * up over five seconds and then plays the next episode; beside it, a way to stay and watch the credits instead.
 */
export function UpNext({ countdown, hold, ended, hidden, onPlay, onDismiss }: UpNextProps) {
  const t = useMessages(upNextMessages)
  const [left, setLeft] = useState(COUNTDOWN_MS)
  useEffect(() => {
    if (!countdown || hold) return
    let last = performance.now()
    const timer = window.setInterval(() => {
      const now = performance.now()
      setLeft((current) => Math.max(0, current - (now - last)))
      last = now
    }, TICK_MS)
    return () => window.clearInterval(timer)
  }, [countdown, hold])
  const play = useEffectEvent(onPlay)
  useEffect(() => {
    if (countdown && left <= 0) play()
  }, [countdown, left])

  const seconds = Math.ceil(left / 1000)
  return (
    <div
      className={cn(
        'absolute bottom-[4.75rem] right-4 z-20 flex items-center gap-2 animate-in fade-in-0 slide-in-from-right-4 duration-300 sm:right-8',
        hidden && 'invisible',
      )}
      // Like the skip button: pressing these leaves the controls as they are and never reaches the picture behind.
      onFocus={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
    >
      <Button variant="secondary" onClick={onDismiss}>
        {ended ? t.cancel : t.watchCredits}
      </Button>
      <Button
        onClick={onPlay}
        className="relative overflow-hidden bg-white text-black hover:bg-white/90"
      >
        {countdown && (
          // Fills from the left as the countdown runs out.
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 bg-black/15 transition-[width] duration-100 ease-linear motion-reduce:transition-none"
            style={{ width: `${(1 - left / COUNTDOWN_MS) * 100}%` }}
          />
        )}
        <span className="relative flex items-center gap-1.5">
          <IconPlayerPlay className="fill-current" />
          {t.nextEpisode}
          {/* Not read out: a name that changes every second would be announced every second. */}
          {countdown && (
            <span aria-hidden className="tabular-nums text-black/60">
              {seconds}
            </span>
          )}
        </span>
      </Button>
    </div>
  )
}
