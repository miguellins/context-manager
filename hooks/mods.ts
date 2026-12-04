import type { EngineInterface } from 'claude-code'

/** The pane id, the poll period and the scan period, shared with register.tsx. */
export const PANE = 'mods'
/** The period, in milliseconds, of the check for a change of the switches file. */
export const POLL_MS = 3000
/** The period, in milliseconds, of the scan for new mods. */
export const SCAN_MS = 10_000

/** A known mod. `hide`: has a Shown/Hidden switch. `ask`: Show also leaves an open request. `tip`: the slash command. */
export type Mod = { name: string; title: string; what: string; pane: boolean; hide: boolean; ask: boolean; tip: string }
/**
 * A row in the pane: a known mod or one found on disk. `switchable`: its source reads switches.json.
 * `folder`: found in a folder (~/.claude/mods, CLAUDE_CODE_PLUGIN_DIRS, dev-mods), not in the marketplace cache.
 */
export type Row = Mod & { switchable: boolean; chatOnly: boolean; folder: boolean }

/** The mods that the pane knows by name, in the order the pane lists them. */
export const MODS: readonly Mod[] = [
  { name: 'cache-clock', title: 'Cache Clock', what: 'Counts down until the cache goes cold', pane: false, hide: true, ask: false, tip: '/cacheclock to show or hide' },
  { name: 'handoff', title: 'Handoff (Refresh)', what: 'Moves a long chat to a fresh one', pane: false, hide: true, ask: true, tip: '/refresh to show it' },
  { name: 'screen-share', title: 'Screen-Share Mode', what: 'Hides emails, phones and amounts on screen', pane: false, hide: false, ask: false, tip: '/screen-share to hide private data' },
  { name: 'brain-dump', title: 'Brain-Dump Shaper', what: 'Turns long rambling prompts into clear briefs', pane: false, hide: false, ask: false, tip: '' },
  { name: 'reflect', title: 'Reflect', what: 'Saves your corrections as lasting rules', pane: false, hide: false, ask: false, tip: '' },
  { name: 'helper-desk', title: 'Helper Desk', what: 'Task progress bar above the prompt, plus a card per subagent', pane: true, hide: true, ask: true, tip: '/helpers to open' },
  { name: 'chat-inventory', title: 'Chat Inventory', what: 'Connectors, files and skills this chat used', pane: true, hide: true, ask: true, tip: '/inventory to open' },
]

/** This chat's session id, set by `setSid`. Module variables reset on a reload; the switches live in the file. */
let sid = ''
/** The text of the switches file at the last poll. */
let lastRaw = ''
/** The last scan and the time it was made. */
let cache: { at: number; rows: Row[] } | null = null

/** The user's home folder from `$HOME`; empty until `initHome` runs. */
let home = ''

/** Reads `$HOME` once per session; without it `homeOf` falls back to the plugin root. */
export async function initHome($: EngineInterface) {
  try {
    home = (await $.env.get('HOME')) ?? ''
  } catch {
    home = ''
  }
}

/** Reads `$HOME` when `initHome` has not run yet: `mcp.connect` can fire before `session.start`. */
export async function ensureHome($: EngineInterface) {
  if (!home) await initHome($)
}

/** The home folder. A plugin loaded from its source folder has no `/.claude/` in its root, so `$HOME` comes first. */
export function homeOf($: EngineInterface) {
  return home || ($.plugin.root.split('/.claude/')[0] ?? '')
}

/** The file that holds the On/Off and Shown/Hidden switches of every chat. */
function switchesPath($: EngineInterface) {
  return `${homeOf($)}/.claude/mods/switches.json`
}

/** Appends a line to ~/.claude/mods-logs/mods.log and keeps the last 50000 characters; never throws. */
export async function log($: EngineInterface, where: string, err: unknown) {
  try {
    const dir = `${homeOf($)}/.claude/mods-logs`
    const file = `${dir}/mods.log`
    await $.process.run(['mkdir', '-p', dir])
    let old = ''
    try {
      old = String(await $.fs.read(file))
    } catch {
      old = ''
    }
    const when = new Date(await $.clock.now()).toISOString()
    const msg = err instanceof Error ? err.message : String(err)
    await $.fs.write(file, `${old}${when} ${where}: ${msg}\n`.slice(-50_000))
  } catch {
    /** Nowhere left to report it. */
  }
}

/** The text of the switches file, or an empty string when it is missing or unreadable. */
async function readRaw($: EngineInterface) {
  try {
    const path = switchesPath($)
    if (!(await $.fs.exists(path))) return ''
    return String(await $.fs.read(path))
  } catch {
    return ''
  }
}

/** The JSON object in the text, or `{}` when it is not an object. */
export function parse(raw: string): Record<string, unknown> {
  try {
    const json = JSON.parse(raw) as unknown
    return json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** The switches as an object. */
export async function readSwitches($: EngineInterface) {
  return parse(await readRaw($))
}

/** True when the mod has `false` in the switches. */
export const isOff = (json: Record<string, unknown>, name: string) => json[name] === false
/** True when the mod has `"<name>:hidden": true` in the switches. */
export const isHidden = (json: Record<string, unknown>, name: string) => json[`${name}:hidden`] === true

/** Writes the switches file and remembers its text, so the poll does not redraw for our own write. */
async function save($: EngineInterface, json: Record<string, unknown>) {
  await $.process.run(['mkdir', '-p', `${homeOf($)}/.claude/mods`])
  const text = `${JSON.stringify(json, null, 2)}\n`
  await $.fs.write(switchesPath($), text)
  lastRaw = text
}

/** Reads, changes and writes the whole file. Off is `false`; on deletes the key. Returns true when the mod is now off. */
export async function flip($: EngineInterface, name: string) {
  const json = await readSwitches($)
  const turnOff = !isOff(json, name)
  if (turnOff) json[name] = false
  else delete json[name]
  await save($, json)
  return turnOff
}

/** Hidden is `"<name>:hidden": true`; shown deletes the key. Returns true when the mod is now hidden. */
export async function flipHidden($: EngineInterface, name: string) {
  const json = await readSwitches($)
  const key = `${name}:hidden`
  const hide = !isHidden(json, name)
  if (hide) json[key] = true
  else delete json[key]
  await save($, json)
  return hide
}

/** Leaves an open request for this chat; the mod reads it and opens its pane. */
export async function askOpen($: EngineInterface, name: string) {
  if (!sid) throw new Error('no session id')
  await $.fs.write(`${homeOf($)}/.claude/mods/.open-${name}-${sid}`, '')
}

/** The text of a file, or an empty string when it is missing or unreadable. */
export async function readText($: EngineInterface, path: string) {
  try {
    if (!(await $.fs.exists(path))) return ''
    return String(await $.fs.read(path))
  } catch {
    return ''
  }
}

/** Folders (or links to folders) directly inside dir. A missing dir is an empty list. */
async function listDirs($: EngineInterface, dir: string) {
  try {
    const entries = await $.fs.list(dir)
    return entries.filter(x => !x.name.startsWith('.') && (x.kind === 'dir' || x.isLink)).map(x => `${dir}/${x.name}`)
  } catch {
    return []
  }
}

/** The install folders in ~/.claude/plugins/installed_plugins.json; left-over cache folders are not in it. */
async function cacheDirs($: EngineInterface, home: string) {
  const plugins = parse(await readText($, `${home}/.claude/plugins/installed_plugins.json`)).plugins
  if (!plugins || typeof plugins !== 'object') return []
  const out = new Set<string>()
  for (const list of Object.values(plugins as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue
    for (const x of list) {
      const path = (x as { installPath?: unknown } | null)?.installPath
      if (typeof path === 'string' && path) out.add(path.replace(/\/+$/, ''))
    }
  }
  return [...out]
}

/** CLAUDE_CODE_PLUGIN_DIRS: folders split by ':', '~' meaning the home folder. */
async function envDirs($: EngineInterface) {
  let raw: string | undefined
  try {
    raw = await $.env.get('CLAUDE_CODE_PLUGIN_DIRS')
  } catch {
    return []
  }
  if (!raw) return []
  const home = homeOf($)
  return raw
    .split(':')
    .map(x => x.trim())
    .filter(Boolean)
    .map(x => (x === '~' ? home : x.startsWith('~/') ? `${home}${x.slice(1)}` : x))
    .map(x => x.replace(/\/+$/, ''))
}

/** Turns `some-name` into `Some Name`. */
function titleCase(name: string) {
  return name
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

/** The text of every hooks source file, tests and backups left out. */
async function hooksSource($: EngineInterface, dir: string) {
  let text = ''
  try {
    const entries = await $.fs.list(`${dir}/hooks`)
    for (const x of entries) {
      if (x.kind !== 'file' || !/\.(tsx?|jsx?|mjs|cjs)$/.test(x.name) || /\.test\./.test(x.name)) continue
      if (x.size > 2_000_000) continue
      text += `${await readText($, `${dir}/hooks/${x.name}`)}\n`
    }
  } catch {
    /** An unreadable hooks folder means nothing is found in it. */
  }
  return text
}

/** The names of the slash commands that a source text registers. */
function commandsIn(source: string) {
  const out: string[] = []
  for (const m of source.matchAll(/command\.register\(\s*\{\s*name:\s*['"`]([^'"`]+)['"`]/g)) {
    const name = m[1] ?? ''
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}

/** True when the folder has at least one entry; a missing folder has none. */
async function hasEntries($: EngineInterface, dir: string) {
  try {
    return (await $.fs.list(dir)).length > 0
  } catch {
    return false
  }
}

/** A mod is a plugin.json plus a hooks.json with "modules", and no skills, agents or MCP servers. Anything else is not one. */
async function inspect($: EngineInterface, dir: string, chatOnly: boolean, fromFolder: boolean): Promise<Row | null> {
  const pluginRaw = await readText($, `${dir}/.claude-plugin/plugin.json`)
  if (!pluginRaw) return null
  const hooksJson = parse(await readText($, `${dir}/hooks/hooks.json`))
  if (!('modules' in hooksJson)) return null
  const plugin = parse(pluginRaw)
  if (plugin.mcpServers || (await readText($, `${dir}/.mcp.json`))) return null
  if ((await hasEntries($, `${dir}/skills`)) || (await hasEntries($, `${dir}/agents`))) return null
  const folder = dir.split('/').pop() ?? ''
  const name = typeof plugin.name === 'string' && plugin.name ? plugin.name : folder
  if (!name || name === 'context-manager') return null
  const source = await hooksSource($, dir)
  const known = MODS.find(m => m.name === name)
  const commands = commandsIn(source).map(c => `/${c}`)
  return {
    name,
    title: known?.title ?? titleCase(name),
    what: known?.what ?? (typeof plugin.description === 'string' ? plugin.description : ''),
    tip: known?.tip ?? commands.join(', '),
    pane: known?.pane ?? false,
    hide: known?.hide ?? false,
    ask: known?.ask ?? false,
    switchable: source.includes('switches.json'),
    chatOnly,
    folder: fromFolder,
  }
}

/** Known mods first in their old order, then new ones A to Z, then this chat's own. */
async function scan($: EngineInterface): Promise<Row[]> {
  const home = homeOf($)
  const found = new Map<string, Row>()
  const dirs: [string, boolean, boolean][] = []
  for (const d of await listDirs($, `${home}/.claude/mods`)) dirs.push([d, false, true])
  for (const d of await envDirs($)) dirs.push([d, false, true])
  const cached = await cacheDirs($, home)
  for (const d of cached) dirs.push([d, false, false])
  if (sid) for (const d of await listDirs($, `${home}/.claude/dev-mods/${sid}`)) dirs.push([d, true, true])
  const seen = new Set<string>()
  for (const [dir, chatOnly, folder] of dirs) {
    if (seen.has(dir)) continue
    seen.add(dir)
    const row = await inspect($, dir, chatOnly, folder)
    if (row && !found.has(row.name)) found.set(row.name, row)
  }
  /** An unreadable or empty plugin cache cannot tell what is installed, so every known mod stays; else only installed ones. */
  const rows: Row[] = MODS.flatMap(m => {
    const hit = found.get(m.name)
    found.delete(m.name)
    if (!hit) return cached.length ? [] : [{ ...m, switchable: true, chatOnly: false, folder: false }]
    return [{ ...m, switchable: hit.switchable, chatOnly: hit.chatOnly, folder: hit.folder }]
  })
  const rest = [...found.values()].sort((a, b) => a.title.localeCompare(b.title))
  return [...rows, ...rest.filter(r => !r.chatOnly), ...rest.filter(r => r.chatOnly)]
}

/** The rows of the pane. The scan is kept for 10 seconds, so drawing stays fast. */
export async function getRows($: EngineInterface, force = false) {
  const now = await $.clock.now()
  if (!force && cache && now - cache.at < SCAN_MS) return cache.rows
  const rows = await scan($)
  cache = { at: now, rows }
  return rows
}

/** The text that tells whether the list of rows changed. */
const sigOf = (rows: readonly Row[]) => rows.map(r => `${r.name}|${r.title}|${r.what}|${r.tip}|${r.switchable}|${r.chatOnly}`).join('\n')

/** While the pane is open, looks again every 10 seconds and redraws when the list changed. */
export async function scanPoll($: EngineInterface) {
  let open = false
  try {
    open = (await $.ui.panes()).some(p => p.id === PANE)
  } catch {
    open = false
  }
  if (!open) return
  const before = sigOf(cache?.rows ?? [])
  const rows = await getRows($, true)
  if (sigOf(rows) !== before) $.ui.invalidate('ui.render')
}

/** Another chat may flip a switch: redraws when the file changes. */
export async function poll($: EngineInterface) {
  const raw = await readRaw($)
  if (raw === lastRaw) return
  lastRaw = raw
  $.ui.invalidate('ui.render')
}

/** Remembers the current switches file text, so poll redraws only on a later change. */
export async function syncRaw($: EngineInterface) {
  lastRaw = await readRaw($)
}

/** Stores this chat's session id, which scan and askOpen use. */
export function setSid(id: string) {
  sid = id
}

/** Drops the kept scan so the next getRows scans again. */
export function resetCache() {
  cache = null
}
