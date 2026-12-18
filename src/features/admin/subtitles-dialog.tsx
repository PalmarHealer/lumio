import type { BaseItemDto, CultureDto, MediaStream, RemoteSubtitleInfo } from '@jellyfin/sdk/lib/generated-client/models'
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api'
import { getLocalizationApi } from '@jellyfin/sdk/lib/utils/api/localization-api'
import { getSubtitleApi } from '@jellyfin/sdk/lib/utils/api/subtitle-api'
import { IconDownload, IconSearch, IconTrash, IconUpload } from '@tabler/icons-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuthedSession } from '@/features/auth/session'
import { defineMessages, useLocale, useMessages } from '@/lib/i18n'
import { subtitleLabel } from '@/lib/track-labels'
import { cn } from '@/lib/utils'

const messages = defineMessages({
  de: {
    title: 'Untertitel',
    hint: 'Die Untertitel dieses Titels: herunterladen, eigene hochladen, externe löschen oder bei den Anbietern suchen.',
    present: 'Vorhanden',
    none: 'Keine Untertitel.',
    embedded: 'In der Datei',
    external: 'Externe Datei',
    forced: 'Erzwungen',
    default: 'Standard',
    hearingImpaired: 'Für Hörgeschädigte',
    download: 'Herunterladen',
    remove: 'Löschen',
    confirmRemove: (name: string) => `„${name}“ löschen? Die Datei wird vom Server entfernt.`,
    removed: 'Gelöscht',
    search: 'Suchen',
    searchTitle: 'Bei Anbietern suchen',
    searchHint: 'Braucht ein Untertitel-Plugin in Jellyfin (z. B. OpenSubtitles).',
    language: 'Sprache',
    perfectMatch: 'Nur exakt passende (zur Datei)',
    searching: 'Suche …',
    noResults: 'Keine Treffer. Ist ein Untertitel-Plugin eingerichtet?',
    get: 'Laden',
    getting: 'Wird geladen …',
    got: 'Untertitel geladen; er erscheint gleich in der Liste.',
    hashMatch: 'Passt zur Datei',
    downloads: (n: number) => `${n.toLocaleString('de')} Downloads`,
    machine: 'Maschinell übersetzt',
    uploadTitle: 'Hochladen',
    file: 'Datei (.srt, .ass, .ssa, .vtt, .sub)',
    uploaded: 'Hochgeladen',
    failed: 'Das hat nicht geklappt.',
  },
  en: {
    title: 'Subtitles',
    hint: "This title's subtitles: download them, upload your own, delete external ones or search the providers.",
    present: 'Present',
    none: 'No subtitles.',
    embedded: 'In the file',
    external: 'External file',
    forced: 'Forced',
    default: 'Default',
    hearingImpaired: 'Hearing impaired',
    download: 'Download',
    remove: 'Delete',
    confirmRemove: (name: string) => `Delete “${name}”? The file is removed from the server.`,
    removed: 'Deleted',
    search: 'Search',
    searchTitle: 'Search the providers',
    searchHint: 'Needs a subtitle plugin in Jellyfin (e.g. OpenSubtitles).',
    language: 'Language',
    perfectMatch: 'Exact matches only (for the file)',
    searching: 'Searching …',
    noResults: 'No results. Is a subtitle plugin set up?',
    get: 'Get',
    getting: 'Downloading …',
    got: 'Subtitle downloaded; it shows up in the list in a moment.',
    hashMatch: 'Matches the file',
    downloads: (n: number) => `${n.toLocaleString('en')} downloads`,
    machine: 'Machine translated',
    uploadTitle: 'Upload',
    file: 'File (.srt, .ass, .ssa, .vtt, .sub)',
    uploaded: 'Uploaded',
    failed: "That didn't work.",
  },
})

/** Video types that carry files with subtitles. */
export const SUBTITLE_TYPES = new Set(['Movie', 'Episode', 'Video', 'MusicVideo'])

const FILE_EXTENSIONS: Record<string, string> = { subrip: 'srt', srt: 'srt', ass: 'ass', ssa: 'ssa', webvtt: 'vtt', vtt: 'vtt', sub: 'sub', microdvd: 'sub' }

/** A file as base64 (Jellyfin's upload takes the bytes encoded so). */
function fileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** Jellyfin's languages, named in the interface language and sorted by that name. */
function useLanguages() {
  const { api } = useAuthedSession()
  const locale = useLocale()
  const cultures = useQuery({ queryKey: ['cultures'], staleTime: Infinity, queryFn: async () => (await getLocalizationApi(api).getCultures()).data })
  return useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: 'language' })
    const nameOf = (culture: CultureDto) => {
      const code = culture.TwoLetterISOLanguageName!
      try {
        const name = names.of(code)
        // Codes the browser has no name for come back as they are.
        return name && name !== code ? name : culture.DisplayName || code
      } catch {
        return culture.DisplayName || code
      }
    }
    // Languages with a two-letter code: the ones subtitles come in (not language families or historic ones).
    return (cultures.data ?? [])
      .filter((culture) => culture.ThreeLetterISOLanguageName && culture.TwoLetterISOLanguageName && culture.TwoLetterISOLanguageName.length === 2)
      .map((culture) => ({ code: culture.ThreeLetterISOLanguageName!, codes: culture.ThreeLetterISOLanguageNames ?? [], name: nameOf(culture) }))
      .sort((a, b) => a.name.localeCompare(b.name, locale))
      .filter((entry, index, list) => index === 0 || entry.name !== list[index - 1]!.name)
  }, [cultures.data, locale])
}

const SELECT = 'h-9 rounded-lg border border-input bg-background/60 px-3 text-sm outline-none focus-visible:border-foreground/35 focus-visible:bg-background'

function StreamRow({ item, sourceId, stream, onChanged }: { item: BaseItemDto; sourceId: string; stream: MediaStream; onChanged: () => void }) {
  const t = useMessages(messages)
  const { api, session } = useAuthedSession()
  // Language, title and marks (forced, SDH) as in the player's menu.
  const name = subtitleLabel(stream)
  const extension = FILE_EXTENSIONS[(stream.Codec ?? '').toLowerCase()] ?? (stream.IsTextSubtitleStream ? 'srt' : null)
  const href = extension
    ? `${api.basePath}/Videos/${item.Id}/${sourceId}/Subtitles/${stream.Index}/0/Stream.${extension}?${new URLSearchParams({ ApiKey: session.accessToken })}`
    : null
  const remove = useMutation({
    mutationFn: () => getSubtitleApi(api).deleteSubtitle({ itemId: item.Id!, index: stream.Index! }),
    onSuccess: () => {
      toast.success(t.removed)
      onChanged()
    },
    onError: () => toast.error(t.failed),
  })
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{name}</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          <Badge variant="secondary">{stream.IsExternal ? t.external : t.embedded}</Badge>
          {stream.Codec && <Badge variant="outline">{stream.Codec.toUpperCase()}</Badge>}
          {stream.IsDefault && <Badge variant="outline">{t.default}</Badge>}
        </div>
      </div>
      <div className="flex gap-1">
        {href && (
          <Button size="sm" variant="ghost" nativeButton={false} render={<a href={href} download={`${item.Name ?? 'subtitle'}.${stream.Language ?? stream.Index}.${extension}`} />}>
            <IconDownload /> {t.download}
          </Button>
        )}
        {stream.IsExternal && (
          <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => window.confirm(t.confirmRemove(name)) && remove.mutate()}>
            <IconTrash /> {t.remove}
          </Button>
        )}
      </div>
    </li>
  )
}

function RemoteSearch({ item, language, onLanguage, onChanged }: { item: BaseItemDto; language: string; onLanguage: (code: string) => void; onChanged: () => void }) {
  const t = useMessages(messages)
  const { api } = useAuthedSession()
  const languages = useLanguages()
  const [perfect, setPerfect] = useState(false)
  const [asked, setAsked] = useState<{ language: string; perfect: boolean } | null>(null)
  const results = useQuery({
    queryKey: ['remote-subtitles', item.Id, asked],
    enabled: !!asked,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => (await getSubtitleApi(api).searchRemoteSubtitles({ itemId: item.Id!, language: asked!.language, isPerfectMatch: asked!.perfect })).data,
  })
  const [getting, setGetting] = useState<string | null>(null)
  const get = useMutation({
    mutationFn: async (result: RemoteSubtitleInfo) => {
      setGetting(result.Id ?? null)
      await getSubtitleApi(api).downloadRemoteSubtitles({ itemId: item.Id!, subtitleId: result.Id! })
    },
    onSuccess: () => {
      toast.success(t.got)
      onChanged()
    },
    onError: () => toast.error(t.failed),
    onSettled: () => setGetting(null),
  })
  return (
    <section className="space-y-3 border-t pt-4">
      <div>
        <h3 className="text-sm font-semibold">{t.searchTitle}</h3>
        <p className="text-xs text-muted-foreground">{t.searchHint}</p>
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          setAsked({ language, perfect })
        }}
      >
        <select aria-label={t.language} className={cn(SELECT, 'min-w-48 flex-1')} value={language} onChange={(event) => onLanguage(event.target.value)}>
          {languages.map((entry) => (
            <option key={entry.code} value={entry.code}>
              {entry.name}
            </option>
          ))}
        </select>
        <Button type="submit" disabled={results.isFetching}>
          <IconSearch /> {t.search}
        </Button>
        <label className="flex w-full items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={perfect} onChange={(event) => setPerfect(event.target.checked)} /> {t.perfectMatch}
        </label>
      </form>
      {results.isFetching && <p className="text-sm text-muted-foreground">{t.searching}</p>}
      {results.isError && <p className="text-sm text-destructive">{t.failed}</p>}
      {results.data && !results.isFetching && results.data.length === 0 && <p className="text-sm text-muted-foreground">{t.noResults}</p>}
      {results.data && results.data.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {results.data.map((result) => (
            <li key={result.Id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">{result.Name}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span>{result.ProviderName}</span>
                  {result.Format && <Badge variant="outline">{result.Format.toUpperCase()}</Badge>}
                  {result.IsHashMatch && <Badge variant="secondary">{t.hashMatch}</Badge>}
                  {result.Forced && <Badge variant="outline">{t.forced}</Badge>}
                  {result.HearingImpaired && <Badge variant="outline">{t.hearingImpaired}</Badge>}
                  {(result.MachineTranslated || result.AiTranslated) && <Badge variant="outline">{t.machine}</Badge>}
                  {result.DownloadCount != null && <span>{t.downloads(result.DownloadCount)}</span>}
                </div>
              </div>
              <Button size="sm" variant="outline" disabled={get.isPending} onClick={() => get.mutate(result)}>
                <IconDownload /> {getting === result.Id ? t.getting : t.get}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Upload({ item, language, onLanguage, onChanged }: { item: BaseItemDto; language: string; onLanguage: (code: string) => void; onChanged: () => void }) {
  const t = useMessages(messages)
  const { api } = useAuthedSession()
  const languages = useLanguages()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [forced, setForced] = useState(false)
  const [hearingImpaired, setHearingImpaired] = useState(false)
  const upload = useMutation({
    mutationFn: async () => {
      const format = file!.name.split('.').pop()!.toLowerCase()
      await getSubtitleApi(api).uploadSubtitle({
        itemId: item.Id!,
        uploadSubtitleDto: { Language: language, Format: format, IsForced: forced, IsHearingImpaired: hearingImpaired, Data: await fileBase64(file!) },
      })
    },
    onSuccess: () => {
      toast.success(t.uploaded)
      setFile(null)
      if (input.current) input.current.value = ''
      onChanged()
    },
    onError: () => toast.error(t.failed),
  })
  return (
    <section className="space-y-3 border-t pt-4">
      <h3 className="text-sm font-semibold">{t.uploadTitle}</h3>
      <label className="grid gap-1 text-sm text-muted-foreground">
        {t.file}
        <input ref={input} type="file" accept=".srt,.ass,.ssa,.vtt,.sub" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:text-secondary-foreground" />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={t.language} className={cn(SELECT, 'min-w-48 flex-1')} value={language} onChange={(event) => onLanguage(event.target.value)}>
          {languages.map((entry) => (
            <option key={entry.code} value={entry.code}>
              {entry.name}
            </option>
          ))}
        </select>
        <Button disabled={!file || upload.isPending} onClick={() => upload.mutate()}>
          <IconUpload /> {t.uploadTitle}
        </Button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={forced} onChange={(event) => setForced(event.target.checked)} /> {t.forced}
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={hearingImpaired} onChange={(event) => setHearingImpaired(event.target.checked)} /> {t.hearingImpaired}
        </label>
      </div>
    </section>
  )
}

/** The interface language's three-letter code as Jellyfin names it ("deu" for German, "eng" for English). */
const DEFAULT_LANGUAGE: Record<string, string> = { de: 'deu', en: 'eng' }

/**
 * A title's subtitles, as jellyfin-web's subtitle editor: the ones there are (download, delete external files), searching
 * and fetching new ones through Jellyfin's subtitle plugins, and uploading a file.
 */
export function SubtitlesDialog({ item, onClose }: { item: BaseItemDto; onClose: () => void }) {
  const t = useMessages(messages)
  const { api, session } = useAuthedSession()
  const client = useQueryClient()
  const locale = useLocale()
  const languages = useLanguages()
  const [chosen, setChosen] = useState<string | null>(null)
  // The interface language until one is picked (matched against every code a language has, e.g. "ger" and "deu").
  const wanted = DEFAULT_LANGUAGE[locale] ?? 'eng'
  const language = chosen ?? languages.find((entry) => entry.code === wanted || entry.codes.includes(wanted))?.code ?? wanted
  const current = useQuery({
    queryKey: ['subtitle-edit', item.Id],
    gcTime: 0,
    queryFn: async () => (await getLibraryApi(api).getItem({ itemId: item.Id!, userId: session.userId })).data,
  })
  const source = current.data?.MediaSources?.[0]
  const streams = (source?.MediaStreams ?? []).filter((stream) => stream.Type === 'Subtitle')
  // Jellyfin adds a fetched subtitle while it refreshes the item: asked again now and once more a little later.
  const changed = () => {
    void current.refetch()
    void client.invalidateQueries({ queryKey: ['item'] })
    void client.invalidateQueries({ queryKey: ['playback'] })
    window.setTimeout(() => void current.refetch(), 4000)
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[calc(100svh-2rem)] flex-col gap-4 overflow-hidden p-6 sm:max-w-2xl">
        <div className="space-y-1 pr-8">
          <DialogTitle className="truncate text-xl font-bold">
            {t.title}: {item.Name}
          </DialogTitle>
          <DialogDescription>{t.hint}</DialogDescription>
        </div>
        <div className="-mx-6 -mb-6 min-h-0 space-y-4 overflow-y-auto px-6 pb-6">
          <section className="space-y-1">
            <h3 className="text-sm font-semibold">{t.present}</h3>
            {current.isLoading && <Skeleton className="h-16 rounded-lg" />}
            {current.data && streams.length === 0 && <p className="text-sm text-muted-foreground">{t.none}</p>}
            {streams.length > 0 && source?.Id && (
              <ul className="divide-y">
                {streams.map((stream) => (
                  <StreamRow key={stream.Index} item={item} sourceId={source.Id!} stream={stream} onChanged={changed} />
                ))}
              </ul>
            )}
          </section>
          <RemoteSearch item={item} language={language} onLanguage={setChosen} onChanged={changed} />
          <Upload item={item} language={language} onLanguage={setChosen} onChanged={changed} />
        </div>
      </DialogContent>
    </Dialog>
  )
}
