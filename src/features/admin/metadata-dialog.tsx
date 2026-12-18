import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models'
import { getItemUpdateApi } from '@jellyfin/sdk/lib/utils/api/item-update-api'
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api'
import { IconDeviceFloppy, IconX } from '@tabler/icons-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useAuthedSession } from '@/features/auth/session'
import { defineMessages, useMessages } from '@/lib/i18n'
import { LOCALIZABLE, localizedKey } from '@/lib/localized'
import { cn } from '@/lib/utils'
import { adminLocalizedKey, LanguagePanel } from './language-dialog'

const messages = defineMessages({
  de: {
    title: 'Metadaten bearbeiten',
    general: 'Allgemein',
    texts: 'Texte und Sprachen',
    generalHint: 'Die Metadaten in Jellyfin, für alle Apps. Übersetzungen nur für Lumio stehen unter „Texte und Sprachen“.',
    name: 'Titel',
    originalTitle: 'Originaltitel',
    sortName: 'Sortiertitel',
    sortNameHint: 'Leer: nach dem Titel',
    season: 'Staffel',
    episode: 'Folge',
    year: 'Jahr',
    premiere: 'Erstausstrahlung / Premiere',
    ended: 'Ende',
    status: 'Status',
    continuing: 'Läuft noch',
    finished: 'Beendet',
    unknown: 'Unbekannt',
    rating: 'Altersfreigabe',
    noRating: 'Keine',
    communityRating: 'Bewertung (0–10)',
    criticRating: 'Kritiken (0–100)',
    tagline: 'Slogan',
    overview: 'Beschreibung',
    genres: 'Genres',
    tags: 'Tags',
    studios: 'Studios',
    addHint: 'Enter zum Hinzufügen',
    remove: (value: string) => `${value} entfernen`,
    ids: 'Kennungen',
    lock: 'Metadaten sperren',
    lockHint: 'Aktualisierungen vom Anbieter überschreiben diese Angaben dann nicht mehr.',
    save: 'Speichern',
    saved: 'Gespeichert',
    failed: 'Das hat nicht geklappt.',
    loading: 'Lädt …',
  },
  en: {
    title: 'Edit metadata',
    general: 'General',
    texts: 'Texts and languages',
    generalHint: "Jellyfin's metadata, for every app. Translations for Lumio only are under “Texts and languages”.",
    name: 'Title',
    originalTitle: 'Original title',
    sortName: 'Sort title',
    sortNameHint: 'Empty: by the title',
    season: 'Season',
    episode: 'Episode',
    year: 'Year',
    premiere: 'Premiere / first aired',
    ended: 'Ended',
    status: 'Status',
    continuing: 'Continuing',
    finished: 'Ended',
    unknown: 'Unknown',
    rating: 'Parental rating',
    noRating: 'None',
    communityRating: 'Rating (0–10)',
    criticRating: 'Critics (0–100)',
    tagline: 'Tagline',
    overview: 'Overview',
    genres: 'Genres',
    tags: 'Tags',
    studios: 'Studios',
    addHint: 'Enter to add',
    remove: (value: string) => `Remove ${value}`,
    ids: 'Ids',
    lock: 'Lock metadata',
    lockHint: "Refreshes from the providers then no longer overwrite what's set here.",
    save: 'Save',
    saved: 'Saved',
    failed: "That didn't work.",
    loading: 'Loading …',
  },
})

/** What the form edits, as plain strings and lists (turned back into Jellyfin's fields on saving). */
interface Draft {
  name: string
  originalTitle: string
  sortName: string
  season: string
  episode: string
  year: string
  premiere: string
  ended: string
  status: string
  rating: string
  communityRating: string
  criticRating: string
  tagline: string
  overview: string
  genres: string[]
  tags: string[]
  studios: string[]
  ids: Record<string, string>
  lock: boolean
}

const dateOnly = (value: string | null | undefined) => (value ? value.slice(0, 10) : '')
const numberText = (value: number | null | undefined) => (value == null ? '' : String(value))

function draftOf(item: BaseItemDto): Draft {
  return {
    name: item.Name ?? '',
    originalTitle: item.OriginalTitle ?? '',
    sortName: item.ForcedSortName ?? '',
    season: numberText(item.ParentIndexNumber),
    episode: numberText(item.IndexNumber),
    year: numberText(item.ProductionYear),
    premiere: dateOnly(item.PremiereDate),
    ended: dateOnly(item.EndDate),
    status: item.Status ?? '',
    rating: item.OfficialRating ?? '',
    communityRating: numberText(item.CommunityRating),
    criticRating: numberText(item.CriticRating),
    tagline: item.Taglines?.[0] ?? '',
    overview: item.Overview ?? '',
    genres: item.Genres ?? [],
    tags: item.Tags ?? [],
    studios: (item.Studios ?? []).map((studio) => studio.Name ?? '').filter(Boolean),
    ids: Object.fromEntries(Object.entries(item.ProviderIds ?? {}).map(([key, value]) => [key, value ?? ''])),
    lock: !!item.LockData,
  }
}

const toNumber = (value: string) => {
  const number = Number(value.replace(',', '.'))
  return value.trim() === '' || !Number.isFinite(number) ? null : number
}
const toDate = (value: string) => (value ? `${value}T00:00:00.000Z` : null)

/**
 * The item as Jellyfin expects it back: everything it had, with the fields changed in the form in place (untouched
 * ones stay exactly as they were, e.g. a premiere's time of day).
 */
function applyDraft(item: BaseItemDto, draft: Draft, initial: Draft): BaseItemDto {
  const changed = (key: keyof Draft) => JSON.stringify(draft[key]) !== JSON.stringify(initial[key])
  const next: BaseItemDto = { ...item }
  if (changed('name')) next.Name = draft.name.trim()
  if (changed('originalTitle')) next.OriginalTitle = draft.originalTitle.trim() || null
  if (changed('sortName')) next.ForcedSortName = draft.sortName.trim() || null
  if (changed('season')) next.ParentIndexNumber = toNumber(draft.season)
  if (changed('episode')) next.IndexNumber = toNumber(draft.episode)
  if (changed('year')) next.ProductionYear = toNumber(draft.year)
  if (changed('premiere')) next.PremiereDate = toDate(draft.premiere)
  if (changed('ended')) next.EndDate = toDate(draft.ended)
  if (changed('status')) next.Status = draft.status || null
  if (changed('rating')) next.OfficialRating = draft.rating || null
  if (changed('communityRating')) next.CommunityRating = toNumber(draft.communityRating)
  if (changed('criticRating')) next.CriticRating = toNumber(draft.criticRating)
  if (changed('tagline')) next.Taglines = draft.tagline.trim() ? [draft.tagline.trim()] : []
  if (changed('overview')) next.Overview = draft.overview.trim() || null
  if (changed('genres')) next.Genres = draft.genres
  if (changed('tags')) next.Tags = draft.tags
  if (changed('studios')) next.Studios = draft.studios.map((name) => item.Studios?.find((studio) => studio.Name === name) ?? { Name: name })
  if (changed('ids')) next.ProviderIds = Object.fromEntries(Object.entries(draft.ids).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value))
  if (changed('lock')) next.LockData = draft.lock
  return next
}

/** The ids a type has in Jellyfin's editor (TMDb, IMDb, TVDb, …), with their names. */
function useEditorInfo(itemId: string) {
  const { api } = useAuthedSession()
  return useQuery({
    queryKey: ['metadata-editor-info', itemId],
    staleTime: 10 * 60_000,
    queryFn: async () => (await getItemUpdateApi(api).getMetadataEditorInfo({ itemId })).data,
  })
}

function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('grid gap-1 text-sm', className)}>
      <span className="flex items-baseline justify-between gap-2 text-muted-foreground">
        {label}
        {hint && <span className="text-xs text-muted-foreground/70">{hint}</span>}
      </span>
      {children}
    </label>
  )
}

const SELECT = 'h-9 w-full rounded-lg border border-input bg-background/60 px-3 text-sm outline-none focus-visible:border-foreground/35 focus-visible:bg-background'

/** A list of short values (genres, tags, studios) as chips: Enter or a comma adds what was typed, × takes one out. */
function ListField({ label, values, onChange }: { label: string; values: string[]; onChange: (values: string[]) => void }) {
  const t = useMessages(messages)
  const [text, setText] = useState('')
  const add = () => {
    const value = text.trim()
    if (value && !values.some((existing) => existing.toLowerCase() === value.toLowerCase())) onChange([...values, value])
    setText('')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      add()
    } else if (event.key === 'Backspace' && !text && values.length) onChange(values.slice(0, -1))
  }
  return (
    <div className="grid gap-1 text-sm">
      <span className="flex items-baseline justify-between gap-2 text-muted-foreground">
        {label}
        <span className="text-xs text-muted-foreground/70">{t.addHint}</span>
      </span>
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-background/60 px-2 py-1.5 focus-within:border-foreground/35 focus-within:bg-background">
        {values.map((value) => (
          <span key={value} className="flex items-center gap-1 rounded-md bg-secondary py-0.5 pl-2 pr-1 text-xs text-secondary-foreground">
            {value}
            <button type="button" aria-label={t.remove(value)} className="rounded p-0.5 hover:bg-foreground/10" onClick={() => onChange(values.filter((other) => other !== value))}>
              <IconX className="size-3" />
            </button>
          </span>
        ))}
        <input
          value={text}
          aria-label={label}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={add}
          className="min-w-24 flex-1 bg-transparent px-1 text-sm outline-none"
        />
      </div>
    </div>
  )
}

function GeneralForm({ item, onSaved }: { item: BaseItemDto; onSaved: () => void }) {
  const t = useMessages(messages)
  const { api, session } = useAuthedSession()
  const client = useQueryClient()
  const info = useEditorInfo(item.Id!).data
  const [initial] = useState(() => draftOf(item))
  const [draft, setDraft] = useState(initial)
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }))
  const type = item.Type ?? ''
  const save = useMutation({
    mutationFn: async () => {
      // Jellyfin replaces the whole item: the current one is fetched fresh, so nothing changed elsewhere meanwhile is lost.
      const current = (await getLibraryApi(api).getItem({ itemId: item.Id!, userId: session.userId })).data
      await getItemUpdateApi(api).updateItem({ itemId: item.Id!, baseItemDto: applyDraft(current, draft, initial) })
    },
    onSuccess: () => {
      toast.success(t.saved)
      void client.invalidateQueries()
      void client.invalidateQueries({ queryKey: localizedKey(item.Id!) })
      void client.invalidateQueries({ queryKey: adminLocalizedKey(item.Id!) })
      onSaved()
    },
    onError: () => toast.error(t.failed),
  })
  // The ids this type has, plus any the item carries that the editor doesn't list.
  const idKeys = [...new Set([...(info?.ExternalIdInfos ?? []).map((entry) => entry.Key ?? ''), ...Object.keys(draft.ids)])].filter(Boolean)
  const idName = (key: string) => info?.ExternalIdInfos?.find((entry) => entry.Key === key)?.Name ?? key
  const ratings = [...new Set([...(info?.ParentalRatingOptions ?? []).map((option) => option.Name ?? ''), draft.rating].filter(Boolean))]
  const text = (key: 'name' | 'originalTitle' | 'sortName' | 'tagline') => ({ value: draft[key], onChange: (event: { target: { value: string } }) => set(key, event.target.value) })

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate()
      }}
    >
      <p className="text-xs text-muted-foreground">{t.generalHint}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t.name} className="sm:col-span-2">
          <Input {...text('name')} required />
        </Field>
        <Field label={t.originalTitle}>
          <Input {...text('originalTitle')} />
        </Field>
        <Field label={t.sortName} hint={t.sortNameHint}>
          <Input {...text('sortName')} />
        </Field>
        {type === 'Episode' && (
          <Field label={t.season}>
            <Input inputMode="numeric" value={draft.season} onChange={(event) => set('season', event.target.value)} />
          </Field>
        )}
        {(type === 'Episode' || type === 'Season') && (
          <Field label={type === 'Season' ? t.season : t.episode}>
            <Input inputMode="numeric" value={draft.episode} onChange={(event) => set('episode', event.target.value)} />
          </Field>
        )}
        <Field label={t.year}>
          <Input inputMode="numeric" value={draft.year} onChange={(event) => set('year', event.target.value)} />
        </Field>
        <Field label={t.premiere}>
          <Input type="date" value={draft.premiere} onChange={(event) => set('premiere', event.target.value)} />
        </Field>
        {type === 'Series' && (
          <>
            <Field label={t.status}>
              <select className={SELECT} value={draft.status} onChange={(event) => set('status', event.target.value)}>
                <option value="">{t.unknown}</option>
                <option value="Continuing">{t.continuing}</option>
                <option value="Ended">{t.finished}</option>
              </select>
            </Field>
            <Field label={t.ended}>
              <Input type="date" value={draft.ended} onChange={(event) => set('ended', event.target.value)} />
            </Field>
          </>
        )}
        <Field label={t.rating}>
          <select className={SELECT} value={draft.rating} onChange={(event) => set('rating', event.target.value)}>
            <option value="">{t.noRating}</option>
            {ratings.map((rating) => (
              <option key={rating} value={rating}>
                {rating}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t.communityRating}>
          <Input inputMode="decimal" value={draft.communityRating} onChange={(event) => set('communityRating', event.target.value)} />
        </Field>
        <Field label={t.criticRating}>
          <Input inputMode="numeric" value={draft.criticRating} onChange={(event) => set('criticRating', event.target.value)} />
        </Field>
        {(type === 'Movie' || type === 'Series') && (
          <Field label={t.tagline} className="sm:col-span-2">
            <Input {...text('tagline')} />
          </Field>
        )}
        <Field label={t.overview} className="sm:col-span-2">
          <textarea
            value={draft.overview}
            rows={6}
            onChange={(event) => set('overview', event.target.value)}
            className="w-full rounded-lg border border-input bg-background/60 p-3 text-sm outline-none focus-visible:border-foreground/35 focus-visible:bg-background"
          />
        </Field>
      </div>
      <ListField label={t.genres} values={draft.genres} onChange={(values) => set('genres', values)} />
      <ListField label={t.tags} values={draft.tags} onChange={(values) => set('tags', values)} />
      <ListField label={t.studios} values={draft.studios} onChange={(values) => set('studios', values)} />
      {idKeys.length > 0 && (
        <section className="space-y-2 border-t pt-4">
          <h3 className="text-sm font-semibold">{t.ids}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {idKeys.map((key) => (
              <Field key={key} label={idName(key)}>
                <Input value={draft.ids[key] ?? ''} onChange={(event) => set('ids', { ...draft.ids, [key]: event.target.value })} />
              </Field>
            ))}
          </div>
        </section>
      )}
      <label className="flex items-start gap-2 border-t pt-4 text-sm">
        <input type="checkbox" className="mt-0.5" checked={draft.lock} onChange={(event) => set('lock', event.target.checked)} />
        <span>
          {t.lock}
          <span className="block text-xs text-muted-foreground">{t.lockHint}</span>
        </span>
      </label>
      <div className="flex justify-end">
        <Button type="submit" disabled={save.isPending || !draft.name.trim()}>
          <IconDeviceFloppy /> {t.save}
        </Button>
      </div>
    </form>
  )
}

/**
 * Edits a title's metadata in place, as Jellyfin's metadata editor does (title, dates, ratings, overview, genres, tags,
 * studios, ids, lock), and, for films and series, Lumio's texts in both languages in a second tab.
 */
export function MetadataDialog({ item, onClose, initialTab = 'general' }: { item: BaseItemDto; onClose: () => void; initialTab?: 'general' | 'texts' }) {
  const t = useMessages(messages)
  const { api, session } = useAuthedSession()
  const localizable = LOCALIZABLE.has(item.Type ?? '')
  const [tab, setTab] = useState(localizable ? initialTab : 'general')
  // Always the current item from the server (not a copy kept by a page), as the form starts from it.
  const current = useQuery({
    queryKey: ['metadata-edit', item.Id],
    gcTime: 0,
    queryFn: async () => (await getLibraryApi(api).getItem({ itemId: item.Id!, userId: session.userId })).data,
  })
  const tabs: Array<['general' | 'texts', string]> = [
    ['general', t.general],
    ['texts', t.texts],
  ]
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[calc(100svh-2rem)] flex-col gap-4 overflow-hidden p-6 sm:max-w-2xl">
        <div className="space-y-1 pr-8">
          <DialogTitle className="truncate text-xl font-bold">
            {t.title}: {item.Name}
          </DialogTitle>
          <DialogDescription className="sr-only">{t.generalHint}</DialogDescription>
        </div>
        {localizable && (
          <div role="tablist" className="flex gap-1 rounded-lg bg-muted p-1">
            {tabs.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                className={cn('flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition', tab === value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="-mx-6 -mb-6 min-h-0 overflow-y-auto px-6 pb-6">
          {/* Both stay mounted, so switching tabs keeps what was typed. */}
          <div hidden={tab !== 'general'}>
            {current.data ? <GeneralForm item={current.data} onSaved={onClose} /> : <p className="text-sm text-muted-foreground">{current.isError ? t.failed : t.loading}</p>}
          </div>
          {localizable && (
            <div hidden={tab !== 'texts'}>
              <LanguagePanel id={item.Id!} onSaved={onClose} />
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
