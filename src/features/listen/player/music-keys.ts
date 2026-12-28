import { useEffect } from 'react'
import { useSettingsIfSignedIn } from '@/features/settings/local-settings'
import { music, useMusic } from './music-player'

/**
 * Space plays and pauses the music anywhere in the app, also on a focused button: after clicking "next" focus stays on
 * it, and the browser would press it again. Text fields, menus, dialogs and the views with keys of their own (the video
 * player, Wrapped, the transition editor) keep Space.
 */
export function useMusicKeys() {
  // Mounted signed out too (the music host): no shortcut then.
  const settings = useSettingsIfSignedIn()
  const { index } = useMusic()
  const active = !!settings?.keyboardShortcuts && index >= 0
  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== ' ' || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented || event.repeat) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('input, textarea, select, [contenteditable], [role=menu], [role=listbox], [role=dialog], [role=alertdialog], [role=slider]')) return
      // Dialogs take the focus (caught above); a hint floating in a corner (a dialog that doesn't) leaves Space alone.
      if (document.querySelector('[data-player], [data-own-keys]')) return
      event.preventDefault()
      music.toggle()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active])
}
