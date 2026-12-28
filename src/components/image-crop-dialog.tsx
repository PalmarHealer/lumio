import { IconZoomIn, IconZoomOut } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Slider } from '@/components/ui/slider'
import { defineMessages, useMessages } from '@/lib/i18n'

const messages = defineMessages({
  de: { title: 'Bildausschnitt wählen', hint: 'Ziehen zum Verschieben, Regler oder Mausrad zum Zoomen.', zoom: 'Zoom', cancel: 'Abbrechen', save: 'Übernehmen' },
  en: { title: 'Choose the part to show', hint: 'Drag to move, use the slider or the mouse wheel to zoom.', zoom: 'Zoom', cancel: 'Cancel', save: 'Apply' },
})

/** The crop frame on screen and the picture made from it. */
const VIEW = 288
const OUTPUT = 512
const MAX_ZOOM = 4

/**
 * Picks the square part of a picture to use (a profile picture, shown round): drag to move it, zoom with the slider or
 * the wheel. Hands back a square JPEG of that part.
 */
export function ImageCropDialog({ file, onCancel, onDone }: { file: File | null; onCancel: () => void; onDone: (cropped: File) => void }) {
  const t = useMessages(messages)
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [zoom, setZoom] = useState(1)
  // The picture's centre offset from the frame's centre, in screen pixels.
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number } } | null>(null)

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const element = new Image()
    element.onload = () => {
      setImage(element)
      setZoom(1)
      setOffset({ x: 0, y: 0 })
    }
    element.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  // At zoom 1 the picture just covers the frame (its shorter side fits).
  const base = image ? VIEW / Math.min(image.naturalWidth, image.naturalHeight) : 1
  const width = image ? image.naturalWidth * base * zoom : VIEW
  const height = image ? image.naturalHeight * base * zoom : VIEW
  // The frame always stays covered.
  const clamp = (next: { x: number; y: number }, w = width, h = height) => ({
    x: Math.max(-(w - VIEW) / 2, Math.min((w - VIEW) / 2, next.x)),
    y: Math.max(-(h - VIEW) / 2, Math.min((h - VIEW) / 2, next.y)),
  })
  const zoomTo = (value: number) => {
    const next = Math.max(1, Math.min(MAX_ZOOM, value))
    if (!image) return setZoom(next)
    // Zoomed around the frame's centre.
    const ratio = next / zoom
    setZoom(next)
    setOffset((current) => clamp({ x: current.x * ratio, y: current.y * ratio }, image.naturalWidth * base * next, image.naturalHeight * base * next))
  }

  const save = () => {
    if (!image || !file) return
    const canvas = document.createElement('canvas')
    canvas.width = OUTPUT
    canvas.height = OUTPUT
    const context = canvas.getContext('2d')
    if (!context) return
    // The frame in the picture's own pixels.
    const scale = base * zoom
    const side = VIEW / scale
    const left = (width / 2 - offset.x - VIEW / 2) / scale
    const top = (height / 2 - offset.y - VIEW / 2) / scale
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, left, top, side, side, 0, 0, OUTPUT, OUTPUT)
    canvas.toBlob(
      (blob) => blob && onDone(new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })),
      'image/jpeg',
      0.9,
    )
  }

  return (
    <Dialog open={!!file} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t.title}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{t.hint}</p>
        <div
          className="relative mx-auto touch-none overflow-hidden rounded-lg bg-muted select-none"
          style={{ width: VIEW, height: VIEW, cursor: drag.current ? 'grabbing' : 'grab' }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { x: event.clientX, y: event.clientY, from: offset }
          }}
          onPointerMove={(event) => {
            const start = drag.current
            if (!start) return
            setOffset(clamp({ x: start.from.x + event.clientX - start.x, y: start.from.y + event.clientY - start.y }))
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onWheel={(event) => zoomTo(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1))}
        >
          {image && (
            <img
              src={image.src}
              alt=""
              draggable={false}
              className="pointer-events-none absolute max-w-none"
              style={{ width, height, left: VIEW / 2 - width / 2 + offset.x, top: VIEW / 2 - height / 2 + offset.y }}
            />
          )}
          {/* The round part that shows as the profile picture; outside it is dimmed. */}
          <div aria-hidden className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgb(0_0_0/0.55)] ring-2 ring-white/80" />
        </div>
        <div className="flex items-center gap-3">
          <IconZoomOut className="size-4 shrink-0 text-muted-foreground" />
          <Slider aria-label={t.zoom} min={1} max={MAX_ZOOM} step={0.01} value={[zoom]} onValueChange={(value) => zoomTo(Array.isArray(value) ? value[0]! : value)} />
          <IconZoomIn className="size-4 shrink-0 text-muted-foreground" />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel}>
            {t.cancel}
          </Button>
          <Button disabled={!image} onClick={save}>
            {t.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
