import { IconFolder } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { desktop } from '@/lib/desktop'
import { defineMessages, useMessages } from '@/lib/i18n'
import { Row, Section } from './fields'

const messages = defineMessages({
  de: {
    title: 'Speicherort',
    description: 'Wo Lumio auf diesem Computer Downloads, Zwischenspeicher und seine übrigen Daten ablegt.',
    label: 'Ordner',
    hint: 'Ein anderer Ordner (etwa auf einer größeren Platte): Lumio startet neu und zieht mit allen Daten dorthin um, mit Fortschrittsanzeige. Die alte Kopie wird erst gelöscht, wenn die neue vollständig ist.',
    default: 'Lumio App Cache',
    hddHint: 'Liegt auf einer Festplatte (HDD). Auf einer SSD laden Lumio und die Zwischenspeicher schneller.',
    change: 'Ordner wählen …',
    reset: 'Zurück zum Standard',
  },
  en: {
    title: 'Storage location',
    description: 'Where Lumio keeps downloads, caches and its other data on this computer.',
    label: 'Folder',
    hint: 'Another folder (say on a bigger drive): Lumio restarts and moves all its data there, showing the progress. The old copy is only deleted once the new one is complete.',
    default: 'Lumio App Cache',
    hddHint: 'On a hard disk (HDD). On an SSD, Lumio and its caches load faster.',
    change: 'Choose folder …',
    reset: 'Back to the default',
  },
})

/** The desktop app's data folder, and moving it (see electron/data-location.mjs). */
export function DataLocationSection() {
  const app = desktop()
  if (!app?.getDataLocation || !app.moveData) return null
  return <Location />
}

function Location() {
  const t = useMessages(messages)
  const app = desktop()!
  const location = useQuery({ queryKey: ['desktop-data-location'], queryFn: () => app.getDataLocation!() })
  const [busy, setBusy] = useState(false)
  const move = async (toDefault: boolean) => {
    setBusy(true)
    try {
      // Asks, then restarts to move (nothing comes back then); otherwise why not.
      const result = await app.moveData!({ toDefault })
      if (result.error) toast.error(result.error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Section anchor="data-location" title={t.title} description={t.description} scope="device">
      <Row label={t.label} hint={t.hint}>
        <div className="flex min-w-0 flex-col items-start gap-2 @xl/settings:items-end">
          <p className="flex max-w-full items-center gap-2 text-sm">
            <IconFolder className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate" title={location.data?.path}>
              {location.data ? (location.data.isDefault ? t.default : location.data.path) : '…'}
            </span>
            {/* The kind of drive, when it can be told (no guess otherwise). */}
            {location.data?.drive && (
              <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold tracking-wide">{location.data.drive.toUpperCase()}</span>
            )}
          </p>
          {location.data?.drive === 'hdd' && <p className="max-w-xs text-xs text-amber-500">{t.hddHint}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void move(false)}>
              {t.change}
            </Button>
            {location.data && !location.data.isDefault && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void move(true)}>
                {t.reset}
              </Button>
            )}
          </div>
        </div>
      </Row>
    </Section>
  )
}
