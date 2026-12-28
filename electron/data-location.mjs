/**
 * Where Lumio keeps its data (downloads, caches, the page's own storage): Electron's user folder by default, or a folder
 * the user chose (another, bigger drive). Moving it happens on a restart, before the page loads anything, with a window
 * showing the progress (as Steam does when it moves a game):
 *
 *   1. choosing a folder notes the move (`pendingMove`) and restarts;
 *   2. the next start copies everything there, checks the copy (every file, same size), and only then switches over
 *      (`dataDir`) and restarts again;
 *   3. that start, now on the new folder, removes the old copy.
 *
 * Interrupted, or out of space, nothing is lost: until step 2 has checked the copy, Lumio keeps using the old folder,
 * and an unfinished copy is cleared and started again (or given up on, with the reason shown).
 */
import { app, BrowserWindow, dialog } from 'electron'
import { existsSync, mkdirSync, readdirSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { copyFile, mkdir, readdir, rm, rmdir, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'

const german = () => app.getLocale().startsWith('de')
/** In the user folder beside the data, never moved: the desktop settings, downloaded updates, Electron's own files. */
const KEEP = new Set(['desktop-settings.json', 'updates', 'Crashpad', 'Local State', 'lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket', 'logs'])
/**
 * Chromium's own caches, rebuilt on their own and held open by its GPU process from the start (so they can't be copied):
 * not moved, but cleared from the old folder afterwards.
 */
const REBUILT = new Set(['GPUCache', 'GrShaderCache', 'ShaderCache', 'GPUPersistentCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Code Cache'])
/** Left in a folder while a copy into it is under way. */
const INCOMPLETE = '.lumio-move-incomplete'
/** Room kept free beyond the data itself. */
const MARGIN = 256 * 1024 * 1024

const defaultDir = () => app.getPath('userData')
const same = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase()

/** Before Electron is ready: the data folder to use this time (the old one while a move is still to be done). */
export function applyDataLocation(settings) {
  const dir = settings.pendingMove ? settings.pendingMove.from : settings.dataDir
  if (dir && !same(dir, defaultDir()) && existsSync(dir)) app.setPath('sessionData', dir)
}

/** The data folder in use now, for the settings page. */
export async function dataLocation() {
  const path = app.getPath('sessionData')
  return { path, isDefault: same(path, defaultDir()), drive: await driveKind(path) }
}

/** What of a folder belongs to the data (all of it, but in the user folder the desktop app's own files stay). */
function entriesOf(dir) {
  return readdirSync(dir).filter((name) => !(same(dir, defaultDir()) && KEEP.has(name)) && name !== INCOMPLETE)
}
/** What gets copied (the rebuilt caches don't). */
const copiedOf = (dir) => entriesOf(dir).filter((name) => !REBUILT.has(name))

/**
 * Whether a folder's drive is an SSD or a hard disk; null when that can't be told (network drives, some USB or RAID
 * setups), rather than a guess.
 */
export async function driveKind(path) {
  const { execFile } = await import('node:child_process')
  const run = (file, args) =>
    new Promise((done) => execFile(file, args, { timeout: 8000, windowsHide: true }, (error, stdout) => done(error ? '' : String(stdout).trim())))
  let existing = path
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing)
  if (process.platform === 'win32') {
    const letter = /^([a-z]):/i.exec(resolve(existing))?.[1]
    if (!letter) return null
    const kind = await run('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$p = Get-Partition -DriveLetter ${letter} -ErrorAction Stop; (Get-PhysicalDisk | Where-Object DeviceId -eq "$((Get-Disk -Number $p.DiskNumber).Number)").MediaType`,
    ])
    return kind === 'SSD' ? 'ssd' : kind === 'HDD' ? 'hdd' : null
  }
  if (process.platform === 'linux') {
    const source = await run('findmnt', ['-no', 'SOURCE', '-T', existing])
    if (!source.startsWith('/dev/')) return null
    const rotational = await run('lsblk', ['-ndo', 'ROTA', source])
    return rotational === '0' ? 'ssd' : rotational === '1' ? 'hdd' : null
  }
  return null
}

/** How the default folder is named (its long path says little). */
const defaultName = () => 'Lumio App Cache'

async function filesUnder(root, names) {
  const files = []
  const walk = async (path) => {
    const info = await stat(path)
    if (info.isDirectory()) {
      for (const child of await readdir(path)) await walk(join(path, child))
    } else if (info.isFile()) files.push({ path, size: info.size })
  }
  for (const name of names) await walk(join(root, name))
  return files
}

function freeBytes(path) {
  let existing = path
  while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing)
  const info = statfsSync(existing)
  return Number(info.bavail) * Number(info.bsize)
}

const formatGb = (bytes) => `${(bytes / 1024 ** 3).toLocaleString(german() ? 'de-DE' : 'en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} GB`

/**
 * From the settings page: pick a folder (or the default one), confirm, note the move and restart. Returns why it can't
 * be done, or nothing (Lumio restarts).
 */
export async function chooseDataLocation(parent, { toDefault }, settings, writeSettings, relaunch) {
  const t = german()
  const from = app.getPath('sessionData')
  let to = defaultDir()
  if (!toDefault) {
    const picked = await dialog.showOpenDialog(parent, {
      title: t ? 'Neuer Speicherort für Lumio' : 'New location for Lumio’s data',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (picked.canceled || !picked.filePaths[0]) return { cancelled: true }
    to = join(picked.filePaths[0], 'Lumio')
  }
  if (same(from, to)) return { error: t ? 'Lumio liegt schon dort.' : 'Lumio’s data is already there.' }
  const inside = (child, parentDir) => resolve(child).toLowerCase().startsWith(resolve(parentDir).toLowerCase() + sep)
  if (inside(to, from) || (inside(from, to) && !same(to, defaultDir())))
    return { error: t ? 'Der neue Ordner darf nicht im alten liegen (oder umgekehrt).' : 'The new folder can’t be inside the old one (or the other way round).' }
  if (!same(to, defaultDir()) && existsSync(to) && readdirSync(to).some((name) => name !== INCOMPLETE))
    return { error: t ? `„${to}“ ist nicht leer.` : `“${to}” isn’t empty.` }
  const files = await filesUnder(from, copiedOf(from))
  const bytes = files.reduce((sum, file) => sum + file.size, 0)
  if (freeBytes(to) < bytes + MARGIN)
    return { error: t ? `Dort ist nicht genug Platz (${formatGb(bytes)} nötig).` : `Not enough space there (${formatGb(bytes)} needed).` }
  // The preview: where from, where to (each with its kind of drive, when known), and how much.
  const [fromDrive, toDrive] = await Promise.all([driveKind(from), driveKind(to)])
  const label = (path, drive) => `${same(path, defaultDir()) ? defaultName() : path}${drive ? ` (${drive.toUpperCase()})` : ''}`
  const lines = t
    ? [`Bisher: ${label(from, fromDrive)}`, `Neu: ${label(to, toDrive)}`, `Datenmenge: ${formatGb(bytes)}`]
    : [`Now: ${label(from, fromDrive)}`, `New: ${label(to, toDrive)}`, `Data: ${formatGb(bytes)}`]
  const hddWarning =
    toDrive === 'hdd'
      ? t
        ? '\n\nAchtung: Der neue Ordner liegt auf einer Festplatte (HDD). Wir empfehlen, die Daten auf einer SSD zu lassen: Auf einer HDD laden Lumio und die Zwischenspeicher spürbar langsamer.'
        : '\n\nNote: the new folder is on a hard disk (HDD). We recommend keeping the data on an SSD: on an HDD, Lumio and its caches load noticeably slower.'
      : ''
  const answer = await dialog.showMessageBox(parent, {
    type: toDrive === 'hdd' ? 'warning' : 'question',
    buttons: t ? ['Umziehen und neu starten', 'Abbrechen'] : ['Move and restart', 'Cancel'],
    defaultId: toDrive === 'hdd' ? 1 : 0,
    cancelId: 1,
    message: t ? 'Lumio-Daten verschieben?' : 'Move Lumio’s data?',
    detail:
      lines.join('\n') +
      hddWarning +
      (t
        ? '\n\nLumio startet neu und kopiert dabei alles (mit Fortschrittsanzeige); das kann bei vielen Downloads einige Minuten dauern. Die alte Kopie wird erst gelöscht, wenn die neue vollständig ist.'
        : '\n\nLumio restarts and copies everything meanwhile (showing the progress); with many downloads this can take a few minutes. The old copy is only deleted once the new one is complete.'),
  })
  if (answer.response !== 0) return { cancelled: true }
  writeSettings({ ...settings, pendingMove: { from, to } })
  relaunch()
  return {}
}

/** The window showing the move (its own memory-only session: the data being copied stays untouched). */
function progressWindow() {
  const t = german()
  const win = new BrowserWindow({
    width: 480,
    height: 190,
    resizable: false,
    minimizable: true,
    maximizable: false,
    closable: false,
    title: 'Lumio',
    backgroundColor: '#0a0a0a',
    autoHideMenuBar: true,
    webPreferences: { partition: 'lumio-mover', sandbox: true, contextIsolation: true },
  })
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;padding:24px;background:#0a0a0a;color:#fafafa;font:14px system-ui,sans-serif}
    h1{font-size:16px;margin:0 0 6px}p{margin:0 0 14px;color:#a1a1aa}
    .bar{height:8px;border-radius:9px;background:#27272a;overflow:hidden}.fill{height:100%;width:0;background:#e50914;transition:width .2s}
  </style></head><body><h1 id="title">${t ? 'Lumio zieht um …' : 'Moving Lumio’s data …'}</h1><p id="text"></p><div class="bar"><div class="fill" id="fill"></div></div>
  <script>window.set=(p,title,text)=>{document.getElementById('fill').style.width=p+'%';if(title)document.getElementById('title').textContent=title;document.getElementById('text').textContent=text}</script></body></html>`
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  const set = (percent, text, title = '') =>
    win.webContents.isLoading() ? undefined : win.webContents.executeJavaScript(`set(${percent},${JSON.stringify(title)},${JSON.stringify(text)})`).catch(() => undefined)
  return { win, set }
}

/**
 * At start, before the main window: a noted move is carried out. `restart`: moved, Lumio should restart on the new
 * folder; otherwise it goes on as usual (nothing to do, or the move failed and the old data stays in use), and `close`
 * takes the progress window away once the main window is there (closing the last window would quit Lumio).
 */
export async function runPendingMove(settings, writeSettings) {
  const move = settings.pendingMove
  if (!move) return { restart: false, close: () => undefined }
  const t = german()
  const { from, to } = move
  const { win, set } = progressWindow()
  await new Promise((done) => win.webContents.once('did-finish-load', done))
  const fail = async (reason) => {
    // The unfinished copy goes; the old data was never touched and stays in use.
    if (!same(to, defaultDir())) await rm(to, { recursive: true, force: true }).catch(() => undefined)
    else await rm(join(to, INCOMPLETE), { force: true }).catch(() => undefined)
    const { pendingMove: _dropped, ...rest } = settings
    writeSettings(rest)
    await set(0, reason, t ? 'Umzug abgebrochen' : 'Move cancelled')
    await dialog.showMessageBox(win, { type: 'error', message: t ? 'Lumio konnte nicht umziehen.' : 'Lumio’s data couldn’t be moved.', detail: `${reason}\n\n${t ? 'Lumio nutzt weiter den bisherigen Ordner; es ist nichts verloren.' : 'Lumio keeps using the old folder; nothing is lost.'}` })
    return { restart: false, close: () => win.destroy() }
  }
  try {
    // All of it goes from the old folder afterwards; Chromium's rebuilt caches aren't copied.
    const names = entriesOf(from)
    const copyNames = names.filter((name) => !REBUILT.has(name))
    const files = await filesUnder(from, copyNames)
    const total = files.reduce((sum, file) => sum + file.size, 0)
    if (freeBytes(to) < total + MARGIN) return await fail(t ? `Nicht genug Platz (${formatGb(total)} nötig).` : `Not enough space (${formatGb(total)} needed).`)
    mkdirSync(to, { recursive: true })
    // Into the default folder (back home): stale leftovers of the same names from before go first.
    if (same(to, defaultDir())) for (const name of copyNames) if (existsSync(join(to, name))) rmSync(join(to, name), { recursive: true, force: true })
    writeFileSync(join(to, INCOMPLETE), String(Date.now()))
    let copied = 0
    let shownAt = 0
    for (const file of files) {
      const target = join(to, relative(from, file.path))
      await mkdir(dirname(target), { recursive: true })
      await copyFile(file.path, target)
      copied += file.size
      if (Date.now() - shownAt > 150) {
        shownAt = Date.now()
        await set(total ? Math.round((copied / total) * 100) : 100, `${formatGb(copied)} / ${formatGb(total)}`)
      }
    }
    await set(100, t ? 'Kopie wird geprüft …' : 'Checking the copy …')
    // Every file there, in full.
    for (const file of files) {
      const copy = statSync(join(to, relative(from, file.path)), { throwIfNoEntry: false })
      if (!copy || copy.size !== file.size) return await fail(t ? `Die Kopie ist unvollständig (${relative(from, file.path)}).` : `The copy is incomplete (${relative(from, file.path)}).`)
    }
    rmSync(join(to, INCOMPLETE), { force: true })
    const { pendingMove: _done, ...rest } = settings
    const next = { ...rest, cleanup: { dir: from, names } }
    if (same(to, defaultDir())) delete next.dataDir
    else next.dataDir = to
    writeSettings(next)
    await set(100, t ? 'Fertig. Lumio startet neu …' : 'Done. Lumio restarts …')
    return { restart: true, close: () => win.destroy() }
  } catch (error) {
    const code = /** @type {{ code?: string }} */ (error).code
    return await fail(code === 'ENOSPC' ? (t ? 'Der Speicher ist voll.' : 'The drive is full.') : String(error instanceof Error ? error.message : error))
  }
}

/** After a move, once Lumio runs on the new folder: the old copy goes (in the background). */
export function cleanupOldData(readSettings, writeSettings) {
  const cleanup = readSettings().cleanup
  if (!cleanup) return
  // Only when the move really took effect (Lumio runs on another folder than the old one).
  if (same(cleanup.dir, app.getPath('sessionData'))) return
  void (async () => {
    for (const name of cleanup.names) await rm(join(cleanup.dir, name), { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined)
    // A chosen folder of Lumio's own goes too once it is empty.
    if (!same(cleanup.dir, defaultDir())) await rmdir(cleanup.dir).catch(() => undefined)
    // Read again: settings may have changed meanwhile.
    const { cleanup: _gone, ...rest } = readSettings()
    writeSettings(rest)
  })()
}
