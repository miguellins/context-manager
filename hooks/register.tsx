import type { EngineInterface, Register } from 'claude-code'
import { MODS, PANE, POLL_MS, SCAN_MS, askOpen, flip, flipHidden, getRows, homeOf, initHome, isHidden, isOff, log, poll, readSwitches, resetCache, scanPoll, setSid, syncRaw } from './mods'
import type { Row } from './mods'
import { repoRoot } from './repo'
import { Badge, Filter, Header, Item, Switch, Tabs, shortPath } from './view'
import type { Scope } from './view'
import { isRepoOff, listMcps, noteServer, saveSeen, setRepoMcp } from './mcps'
import type { McpItem } from './mcps'
import { fillNotes, noteFor, signatureOf } from './notes'
import type { Note as ItemNote } from './notes'
import { globalEnabled, listPlugins, pluginKeyOf, setGlobalPlugin, setRepoPlugin } from './plugins'
import type { PluginItem } from './plugins'
import { costText, formatTokens, globalTotal, readCosts } from './costs'
import type { Costs } from './costs'
import { listSkills, pluginSkills, setSkill } from './skills'
import type { SkillItem } from './skills'

/**
 * The Context Manager pane has two tabs: Global (every folder) and the folder of this chat. Each tab lists mods, plugins, MCP servers and skills with an On/Off switch.
 * Mods also have Open and Hide/Show; the list of mods is found on disk (~/.claude/mods, CLAUDE_CODE_PLUGIN_DIRS, this chat's dev-mods).
 * A plugin or skill press shows Reload; an MCP server press shows a restart hint.
 */

/** The title of the Context Manager pane. */
const TITLE = 'Context Manager'
/** The state key of the pane scope: `global` or `folder`. */
const SCOPE = { plugin: 'context-manager', key: 'scope' } as const

/** The state key of the filter under the tabs: `all`, `on` or `off`. */
const FILTER = { plugin: 'context-manager', key: 'filter' } as const

/** The state key of the row ids in the order of the last sort; empty asks the next drawing to sort. */
const ORDER = { plugin: 'context-manager', key: 'order' } as const

/** The state key of the row ids that the last sort kept under the filter. */
const SHOWN = { plugin: 'context-manager', key: 'shown' } as const

/** The sort that the last drawing computed while the stored order was empty; drawing cannot write state, so the next press handler stores it. */
let lastSort: { order: string[]; shown: string[]; scope: Scope; filter: string; ids: string } | null = null

/** Bumped by each resort; a drawing that started before a resort must not store its sort. */
let generation = 0

/** Asks for a new sort: clears the stored order and the drawing's own copy. */
async function resort($: EngineInterface) {
  lastSort = null
  generation++
  await $.state.set(ORDER, [])
}

/** Stores the sort that the last drawing computed, so the press that follows keeps every row in place. */
async function keepOrder($: EngineInterface) {
  if (!lastSort) return
  const { order, shown } = lastSort
  lastSort = null
  await $.state.set(SHOWN, shown)
  await $.state.set(ORDER, order)
  generation++
}

/** One row of the pane: its sort id, cost id, switch state, token count (Memory and Agents), controls width and element (given the shared controls width). */
type Entry = { id: string; cid: string; on: boolean; tokens?: number; w: number; el: (controlsWidth: number) => JSX.Element }

/** The cells that the controls of a row need: the widths of its parts, one cell between them. */
const span = (...ws: number[]) => ws.filter(Boolean).reduce((sum, w) => sum + w, 0) + Math.max(0, ws.filter(Boolean).length - 1)

/** The state key of the element ids pressed since the last reload; each gets a Reload button. */
const RELOAD = { plugin: 'context-manager', key: 'reload' } as const

/** The state key of the MCP element ids pressed since the last restart; each shows a restart hint. */
const RESTART = { plugin: 'context-manager', key: 'restart' } as const

/** The line a mod row shows when its source does not read switches.json. */
const NOT_SWITCHABLE = 'Not switchable yet. Ask Claude: add the /cm switch to this mod.'

/** True while a note fill runs, so a second /cm starts no other fill. */
let filling = false

/** One item for the notes: its store id, name, description and tool names. */
type NoteItem = { id: string; name: string; description: string; tools: string[] }

/** The note item of a mod row; its description is the hand-written `what`. */
function modItem(m: Row): NoteItem {
  return { id: `mod:${m.name}`, name: m.name, description: m.what, tools: [] }
}

/** The note item of a plugin row. */
function pluginItem(p: PluginItem): NoteItem {
  return { id: `plugin:${p.key}`, name: p.name, description: p.description, tools: [] }
}

/** The note item of an MCP row; a server has no description, only tool names. */
function mcpItem(m: McpItem): NoteItem {
  return { id: `mcp:${m.name}`, name: m.name, description: '', tools: m.tools }
}

/** The `Skills:` line of a plugin row: the first 3 names, then `+N`; undefined when it has none. */
function skillLine(names: readonly string[]): string | undefined {
  if (!names.length) return undefined
  const more = names.length > 3 ? `, +${names.length - 3}` : ''
  return `Skills: ${names.slice(0, 3).join(', ')}${more}`
}

/** The cost id of a plugin row: its name, without the `@marketplace` suffix of the key. */
function pluginId(p: PluginItem): string {
  return `plugin:${p.key.split('@')[0]}`
}

/** Installed plugins that are not mod rows; context-manager never lists itself. */
async function pluginRows($: EngineInterface, mods: readonly Row[]): Promise<PluginItem[]> {
  const names = new Set(mods.map(m => m.name))
  return (await listPlugins($)).filter(p => p.name !== 'context-manager' && !names.has(p.name))
}

/** Asks Haiku for the missing notes of the mod, plugin and MCP rows, then redraws; one fill at a time. */
async function fillAll($: EngineInterface) {
  if (filling) return
  filling = true
  try {
    const mods = await getRows($)
    const plugins = await pluginRows($, mods)
    const mcps = await listMcps($)
    await fillNotes($, [...mods.map(modItem), ...plugins.map(pluginItem), ...mcps.map(mcpItem)])
    $.ui.invalidate('ui.render')
  } finally {
    filling = false
  }
}

/** Flips a plugin in the file of the tab: the user settings on Global, this repo's settings.local.json on the folder tab. True when it wrote. */
async function pressPlugin($: EngineInterface, key: string, scope: Scope): Promise<boolean> {
  try {
    if (scope === 'global') return await setGlobalPlugin($, key, !(await globalEnabled($, key)))
    return await setRepoPlugin($, key, !((await listPlugins($)).find(p => p.key === key)?.enabled ?? true))
  } catch (err) {
    await log($, `${scope} ${key}`, err)
    return false
  }
}

/** Registers the session start, the /cm command, the MCP hold, the press handlers and the pane render. */
export const register: Register = on => {
  /** Sets up the home folder, the /cm command and the two polls; any error goes to the log. */
  on('session.start', async ($, e, next) => {
    try {
      await initHome($)
      setSid(await $.session.id())
      resetCache()
      lastSort = null
      await $.command.register({ name: 'cm', description: 'Open the Context Manager pane: tabs for Global and this folder, with On/Off switches for mods, plugins, MCP servers and skills', immediate: true })
      await syncRaw($)
      $.clock.every(POLL_MS, () => {
        void poll($).catch(err => log($, 'poll', err))
      })
      $.clock.every(SCAN_MS, () => {
        void scanPoll($).catch(err => log($, 'scan', err))
      })
    } catch (err) {
      await log($, 'session start', err)
    }
    return next(e)
  })

  /** Opens the Context Manager pane and starts a note fill after the pane is up. */
  on('command.run', { command: 'cm' }, async $ => {
    try {
      await getRows($)
    } catch (err) {
      await log($, 'scan on open', err)
    }
    await $.state.set(SCOPE, 'folder')
    await $.state.set(FILTER, 'all')
    await resort($)
    await $.ui.open({ id: PANE, title: TITLE })
    $.clock.after(0, () => {
      void fillAll($).catch(err => log($, 'notes', err))
    })
    return { text: 'Opened the Context Manager pane.' }
  })

  /** Holds a server back in a repo whose mcpOff lists it; any error lets the server through. */
  on('mcp.connect', async ($, e, next) => {
    try {
      noteServer(e.server, e.provider)
      await saveSeen($)
      if (await isRepoOff($, e.server)) {
        return { value: { isConnected: false, reason: 'disabled', message: `context-manager holds ${e.server} in this repository.` } }
      }
    } catch (err) {
      await log($, 'mcp.connect', err)
    }
    return next(e)
  })

  /** A scope tab: Global or the folder of this chat. */
  on('ui.press', { plugin: 'context-manager', element: /^tab-(global|folder)$/ }, async ($, e) => {
    await $.state.set(SCOPE, e.element === 'tab-global' ? 'global' : 'folder')
    await resort($)
    return { element: e.element }
  })

  /** A filter segment: stores the filter and asks for a new sort. */
  on('ui.press', { plugin: 'context-manager', element: /^filter-(all|on|off)$/ }, async ($, e) => {
    await $.state.set(FILTER, e.element === 'filter-on' ? 'on' : e.element === 'filter-off' ? 'off' : 'all')
    await resort($)
    return { element: e.element }
  })

  /**
   * The switch of a mod, plugin or MCP row; the tab decides what it writes (see the table in the design).
   * Presses come here, not to onPress, because a closure lives for one drawing only.
   */
  on('ui.press', { plugin: 'context-manager', element: /^sw-(mod|plugin|mcp|skill)-.+$/ }, async ($, e) => {
    await keepOrder($)
    /** The kind and the name (or `<name>@<marketplace>` key) that the element id carries. */
    const [, kind, name] = /^sw-(mod|plugin|mcp|skill)-(.+)$/.exec(e.element) ?? []
    /** The tab that decides which file the press writes. */
    const scope: Scope = (await $.state.get(SCOPE)).value ?? 'folder'
    /** True when a press wrote a setting that only a reload applies. */
    let wrote = false
    /** The file of a write that failed, for the toast. */
    let failed = ''
    /** Runs one write on `file`; a false answer or a throw marks the file as failed. */
    const attempt = async (file: string, run: () => Promise<boolean | void>) => {
      try {
        if ((await run()) === false) failed = file
        else wrote = true
      } catch (err) {
        failed = file
        await log($, `${kind} ${name}`, err)
      }
    }
    /** The settings file of the tab, as the toast names it. */
    const settings = scope === 'global' ? '~/.claude/settings.json' : '.claude/settings.local.json'
    try {
      if (kind === 'mod') {
        const mod = (await getRows($)).find(m => m.name === name)
        if (scope === 'global') {
          if (mod?.switchable) {
            await attempt('~/.claude/mods/switches.json', async () => {
              await flip($, name as string)
            })
            wrote = false
          }
        } else if (mod && !mod.folder) {
          const key = await pluginKeyOf($, name as string)
          if (key) await attempt(settings, () => pressPlugin($, key, scope))
        }
      } else if (kind === 'plugin') {
        await attempt(settings, () => pressPlugin($, name as string, scope))
      } else if (kind === 'skill') {
        const item = (await listSkills($, scope)).find(k => k.name === name)
        if (item) await attempt(settings, () => setSkill($, scope, item.name, !item.enabled))
      } else if (scope === 'folder') {
        const item = (await listMcps($)).find(m => m.name === name && m.controllable)
        if (item) await attempt('.claude/mods/repo-switches.json', () => setRepoMcp($, item.name, !item.enabled))
      }
    } catch (err) {
      await log($, `${kind} ${name}`, err)
    }
    if (failed) {
      try {
        $.ui.toast(`Could not write ${failed}`)
      } catch (err) {
        await log($, 'toast', err)
      }
    }
    if (wrote) {
      if (kind === 'mcp') {
        const ids = (await $.state.get(RESTART)).value ?? []
        if (!ids.includes(e.element)) await $.state.set(RESTART, [...ids, e.element])
      } else {
        const ids = (await $.state.get(RELOAD)).value ?? []
        if (!ids.includes(e.element)) await $.state.set(RELOAD, [...ids, e.element])
      }
    }
    $.ui.invalidate('ui.render')
    return { element: e.element }
  })

  /** Reload: runs /reload-plugins once the session is idle; the list of pressed switches clears only when it succeeds. */
  on('ui.press', { plugin: 'context-manager', element: /^reload-.+$/ }, async ($, e) => {
    await keepOrder($)
    $.clock.after(0, () => {
      void (async () => {
        try {
          await $.command.run({ command: 'reload-plugins', args: '' })
          await $.state.set(RELOAD, [])
          $.ui.invalidate('ui.render')
        } catch (err) {
          await log($, 'reload', err)
        }
      })()
    })
    return { element: e.element }
  })

  /** The Shown/Hidden switch of a mod row; a mod that is off cannot be shown. */
  on('ui.press', { plugin: 'context-manager', element: /^show-.+$/ }, async ($, e) => {
    await keepOrder($)
    const name = e.element.slice('show-'.length)
    const mod = (await getRows($)).find(m => m.name === name && m.hide && m.switchable)
    if (!mod) return { element: e.element }
    try {
      if (isOff(await readSwitches($), name)) return { element: e.element }
      const nowHidden = await flipHidden($, name)
      if (!nowHidden && mod.ask) await askOpen($, name)
    } catch (err) {
      await log($, `show ${name}`, err)
    }
    $.ui.invalidate('ui.render')
    return { element: e.element }
  })

  /** Open: for a side pane that is On and Shown, asks this chat to open it again. */
  on('ui.press', { plugin: 'context-manager', element: /^open-.+$/ }, async ($, e) => {
    await keepOrder($)
    const name = e.element.slice('open-'.length)
    const mod = (await getRows($)).find(m => m.name === name && m.pane && m.switchable)
    if (!mod) return { element: e.element }
    try {
      const json = await readSwitches($)
      if (isOff(json, name) || isHidden(json, name)) return { element: e.element }
      await askOpen($, name)
    } catch (err) {
      await log($, `open ${name}`, err)
    }
    $.ui.invalidate('ui.render')
    return { element: e.element }
  })

  /** Draws the pane: the mod rows, the plugin rows, the MCP rows and the footer line. */
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    /** The sort generation when this drawing started. */
    const started = generation
    /** The components of the current surface, resolved once. */
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const desktop = e.surface === 'desktop'
    /** The handler of every button: presses go to `ui.press`, not here. */
    const noop = () => undefined
    const json = await readSwitches($)
    const scope: Scope = (await $.state.get(SCOPE)).value ?? 'folder'
    let folder = ''
    try {
      folder = shortPath(await repoRoot($), homeOf($), 30)
    } catch (err) {
      await log($, 'folder', err)
    }
    const cols = Math.max(24, e.props.bodyColumns)

    /** The mod rows; a scan error falls back to the known mods. */
    let list: Row[] = []
    try {
      list = await getRows($)
    } catch (err) {
      await log($, 'scan', err)
      list = MODS.map(m => ({ ...m, switchable: true, chatOnly: false, folder: false }))
    }
    /** The installed plugins and the MCP servers; a read error leaves the list empty. */
    let installed: PluginItem[] = []
    let mcps: McpItem[] = []
    try {
      installed = await listPlugins($)
    } catch (err) {
      await log($, 'plugins', err)
    }
    try {
      mcps = await listMcps($)
    } catch (err) {
      await log($, 'mcps', err)
    }
    /** The skills of the tab; a read error leaves the list empty. */
    let skills: SkillItem[] = []
    try {
      skills = (await listSkills($, scope)).sort((a, b) => a.name.localeCompare(b.name))
    } catch (err) {
      await log($, 'skills', err)
    }
    /** The stored and live token costs; readCosts falls back to the stored ones on an error. */
    const costs: Costs = await readCosts($)
    /** The skills of the other tab, for the totals. */
    let otherSkills: SkillItem[] = []
    try {
      otherSkills = await listSkills($, scope === 'global' ? 'folder' : 'global')
    } catch (err) {
      await log($, 'skills', err)
    }
    /** The cost text of the id `id`. */
    const cost = (id: string, isOn: boolean) => costText(costs.items.get(id), isOn)
    /** The id that holds the cost of a mod row: `plugin:<name>`, else `mcp:<name>` (its registered tools), else `mod:<name>`. */
    const modKey = (name: string) => [`plugin:${name}`, `mcp:${name}`].find(id => costs.items.has(id)) ?? `mod:${name}`
    /** A cost with no sign, dim in the row: empty when unknown. */
    const unsigned = (n: number | undefined) => (n === undefined ? '' : formatTokens(n))
    /** The sum of the stored costs of the on entries `[id, on]`, as `-<n>`; empty when none has a cost. */
    const subtotal = (entries: [string, boolean][]) => {
      const known = entries.filter(([id, isOn]) => isOn && costs.items.has(id))
      return known.length ? costText(known.reduce((sum, [id]) => sum + (costs.items.get(id) ?? 0), 0), true) : ''
    }
    /** The plugins that are not mod rows and the note of each item. */
    const modNames = new Set(list.map(m => m.name))
    const plugins = installed.filter(p => p.name !== 'context-manager' && !modNames.has(p.name))
    const notes = new Map<string, ItemNote | null>()
    for (const i of [...list.map(modItem), ...plugins.map(pluginItem), ...mcps.map(mcpItem)]) {
      try {
        notes.set(i.id, await noteFor($, i.id, signatureOf(i.name, i.description, i.tools)))
      } catch {
        notes.set(i.id, null)
      }
    }
    /** The control of a row with nothing to press on this tab. */
    const none = <Box />
    /** The switches pressed since the last reload. */
    const pending: string[] = (await $.state.get(RELOAD)).value ?? []
    /** The MCP switches pressed since the last restart. */
    const restarts: string[] = (await $.state.get(RESTART)).value ?? []
    /** The dim restart hint after the MCP switch `id`, when that switch was pressed. */
    const restart = (id: string) => (restarts.includes(id) ? <Text dimColor>↻ restart</Text> : null)
    /** The Reload button after the switch `id`, when that switch was pressed. */
    const reload = (id: string) =>
      pending.includes(id) ? (
        <Button key={`reload-${id}`} plain onPress={noop}>
          ↻ Reload
        </Button>
      ) : null

    /** The global state of each installed mod plugin, for the Global tab and the Global total. */
    const modGlobals = new Map<string, boolean>()
    for (const m of list) {
      const p = m.folder ? undefined : installed.find(x => x.name === m.name)
      if (!p) continue
      try {
        modGlobals.set(m.name, await globalEnabled($, p.key))
      } catch {
        modGlobals.set(m.name, p.enabled)
      }
    }
    /** One entry per mod: one switch, picked by the tab. */
    const rows: Entry[] = list.map(m => {
      const off = m.switchable && isOff(json, m.name)
      const hidden = isHidden(json, m.name)
      /** A mod that runs from a folder ignores the marketplace copy's key; its switch could load the mod twice. */
      const plugin = m.folder ? undefined : installed.find(p => p.name === m.name)
      /** The marketplace copy is off in enabledPlugins, so Claude Code does not load the mod. */
      const unloaded = plugin ? !(scope === 'global' ? (modGlobals.get(m.name) ?? plugin.enabled) : plugin.enabled) : false
      /** The text of the row and its controls on the current tab. */
      const extra = [m.chatOnly ? 'This chat only' : '', scope === 'global' && !m.switchable ? NOT_SWITCHABLE : ''].filter(Boolean).join(' ')
      /** Open and Hide/Show: a key while the mod is On (and Shown for Open), dim text otherwise. */
      const open = m.pane && m.switchable && !unloaded ? (
        off || hidden ? (
          <Text dimColor>Open</Text>
        ) : (
          <Button key={`open-${m.name}`} plain onPress={noop}>
            Open
          </Button>
        )
      ) : null
      /** Hide/Show on the Global tab: a key while the mod is On, dim text while it is Off. */
      const show =
        scope === 'global' && m.hide && m.switchable && !unloaded ? (
          off ? (
            <Text dimColor>{hidden ? 'Show' : 'Hide'}</Text>
          ) : (
            <Button key={`show-${m.name}`} plain onPress={noop}>
              <Text>{hidden ? 'Show' : 'Hide'}</Text>
            </Button>
          )
        ) : null
      /** The switch: Global flips switches.json; the folder tab flips the marketplace copy, which a folder-run mod lacks. */
      const sw =
        scope === 'global' ? (
          !m.switchable || unloaded ? null : <Switch id={`sw-mod-${m.name}`} on={!off} desktop={desktop} ui={ui} />
        ) : plugin ? (
          <Box flexDirection="row" alignItems="center" gap={1}>
            {reload(`sw-mod-${m.name}`)}
            <Switch id={`sw-mod-${m.name}`} on={plugin.enabled} desktop={desktop} ui={ui} />
          </Box>
        ) : (
          <Badge id={`mod-${m.name}`} label="Global" tip="Only available in Global" desktop={desktop} ui={ui} />
        )
      /** The row's controls: Open, Hide/Show and the switch, or an empty box when none apply. */
      const controls = open || show || sw ? (
        <Box flexDirection="row" alignItems="center" gap={1}>
          {open}
          {show}
          {sw}
        </Box>
      ) : (
        none
      )
      const el = (cw: number) => (
        <Item
          controlsWidth={cw}
          key={`row-${m.name}`}
          id={m.name}
          title={m.title}
          on={!off && !unloaded}
          cost={cost(modKey(m.name), !off && !unloaded)}
          description={notes.get(modItem(m).id)?.what ?? m.what}
          tip={m.tip}
          extra={extra || undefined}
          controls={controls}
          width={cols}
          desktop={desktop}
          ui={ui}
        />
      )
      /** The state the switch draws on this tab: the plugin's on the folder tab, else the mod's own. */
      const drawn = scope === 'folder' && plugin ? plugin.enabled : !off && !unloaded
      /** The cells the controls need. */
      const w = span(open ? 4 : 0, show ? 4 : 0, sw ? span(scope === 'folder' && plugin && pending.includes(`sw-mod-${m.name}`) ? 8 : 0, 6) : 0)
      return { id: `mod:${m.name}`, cid: modKey(m.name), on: drawn, w, el }
    })

    /** The global state of each plugin, for the Global tab. */
    const globals = new Map<string, boolean>()
    for (const p of plugins) {
      try {
        globals.set(p.key, await globalEnabled($, p.key))
      } catch {
        globals.set(p.key, p.enabled)
      }
    }
    /** The skill folder names of each plugin row. */
    const pluginNames = new Map<string, string[]>()
    for (const p of plugins) {
      try {
        pluginNames.set(p.key, await pluginSkills($, p.installPath))
      } catch {
        pluginNames.set(p.key, [])
      }
    }
    /** The state a plugin row shows on the current tab. */
    const shown = (p: PluginItem) => (scope === 'global' ? (globals.get(p.key) ?? p.enabled) : p.enabled)
    /** One row per installed plugin that is not a mod; the tab decides which file its switch writes. */
    const pluginList: Entry[] = plugins.map(p => ({
      id: `plugin:${p.key}`,
      cid: pluginId(p),
      on: shown(p),
      w: span(pending.includes(`sw-plugin-${p.key}`) ? 8 : 0, 6),
      el: cw => (
      <Item
        controlsWidth={cw}
        key={`plugin-${p.key}`}
        id={`plugin-${p.key}`}
        title={p.name}
        on={shown(p)}
        cost={cost(pluginId(p), shown(p))}
        description={notes.get(pluginItem(p).id)?.what ?? p.description}
        extra={skillLine(pluginNames.get(p.key) ?? [])}
        controls={
          <Box flexDirection="row" alignItems="center" gap={1}>
            {reload(`sw-plugin-${p.key}`)}
            <Switch id={`sw-plugin-${p.key}`} on={shown(p)} desktop={desktop} ui={ui} />
          </Box>
        }
        width={cols}
        desktop={desktop}
        ui={ui}
      />
      ),
    }))
    /** One row per MCP server; its switch is on the folder tab. */
    const mcpList: Entry[] = mcps.filter(m => m.controllable).map(m => ({
      id: `mcp:${m.name}`,
      cid: `mcp:${m.name}`,
      on: scope === 'global' ? true : m.enabled,
      w: scope === 'global' ? 6 : span(restarts.includes(`sw-mcp-${m.name}`) ? 9 : 0, 6),
      el: cw => (
      <Item
        controlsWidth={cw}
        key={`mcp-${m.name}`}
        id={`mcp-${m.name}`}
        title={m.label}
        on={scope === 'global' ? false : m.enabled}
        cost={scope === 'global' ? unsigned(costs.items.get(`mcp:${m.name}`)) : cost(`mcp:${m.name}`, m.enabled)}
        description={notes.get(mcpItem(m).id)?.what ?? ''}
        controls={
          scope === 'global' ? (
            <Badge id={`mcp-${m.name}`} label="Folder" tip="Only available in a folder" desktop={desktop} ui={ui} />
          ) : (
            <Box flexDirection="row" alignItems="center" gap={1}>
              {restart(`sw-mcp-${m.name}`)}
              <Switch id={`sw-mcp-${m.name}`} on={m.enabled} desktop={desktop} ui={ui} />
            </Box>
          )
        }
        width={cols}
        desktop={desktop}
        ui={ui}
      />
      ),
    }))

    /** One row per skill, sorted by name. */
    const skillList: Entry[] = skills.map(k => ({
      id: `skill:${k.name}`,
      cid: `skill:${k.id}`,
      on: k.enabled,
      w: span(pending.includes(`sw-skill-${k.name}`) ? 8 : 0, 6),
      el: cw => (
      <Item
        controlsWidth={cw}
        key={`skill-${k.name}`}
        id={`skill-${k.name}`}
        title={k.name}
        on={k.enabled}
        cost={k.manual ? '0' : cost(`skill:${k.id}`, k.enabled)}
        description={k.description}
        tip={k.manual ? `Only by /${k.name}. Not in context.` : undefined}
        controls={
          <Box flexDirection="row" alignItems="center" gap={1}>
            {reload(`sw-skill-${k.name}`)}
            <Switch id={`sw-skill-${k.name}`} on={k.enabled} desktop={desktop} ui={ui} />
          </Box>
        }
        width={cols}
        desktop={desktop}
        ui={ui}
      />
      ),
    }))

    /** One read-only row per memory file, with `~` for the home folder; no controls, always on. */
    const memoryList: Entry[] = costs.memory.map(m => ({
      id: `memory:${m.path}`,
      cid: `memory:${m.path}`,
      on: true,
      tokens: m.tokens,
      w: 0,
      el: () => <Item key={`memory-${m.path}`} id={`memory-${m.path}`} title={shortPath(m.path, homeOf($), Math.max(10, cols - 12))} on cost={formatTokens(m.tokens)} description="" controls={none} width={cols} desktop={desktop} ui={ui} />,
    }))
    /** One read-only row per agent that belongs to no plugin; no controls, always on. */
    const agentList: Entry[] = costs.agents.map(a => ({
      id: `agent:${a.type}`,
      cid: `agent:${a.type}`,
      on: true,
      tokens: a.tokens,
      w: 0,
      el: () => <Item key={`agent-${a.type}`} id={`agent-${a.type}`} title={a.type} on cost={formatTokens(a.tokens)} description="" controls={none} width={cols} desktop={desktop} ui={ui} />,
    }))

    /** The controllable MCP servers, the skills of each tab and their switches. */
    const controllable = mcps.filter(m => m.controllable)
    const folderSkills = scope === 'folder' ? skills : otherSkills
    const globalSkills = scope === 'global' ? skills : otherSkills
    /** The ids on under Global, mods included; MCP servers have no global switch, so all count. */
    const globalOn = [
      ...list.filter(m => !(m.switchable && isOff(json, m.name)) && (m.folder || (modGlobals.get(m.name) ?? installed.find(p => p.name === m.name)?.enabled ?? true))).map(m => modKey(m.name)),
      ...plugins.filter(p => globals.get(p.key) ?? p.enabled).map(pluginId),
      ...controllable.map(m => `mcp:${m.name}`),
      ...globalSkills.filter(k => k.enabled).map(k => `skill:${k.id}`),
    ]
    /** Every id that has a row, whatever its switch state. */
    const rowIds = new Set([...list.map(m => modKey(m.name)), ...plugins.map(pluginId), ...controllable.map(m => `mcp:${m.name}`), ...folderSkills.map(k => `skill:${k.id}`), ...globalSkills.map(k => `skill:${k.id}`)])
    /** The part of the folder total that no row changes: the total minus the live costs of every row id; `null` total when unknown. */
    const total = costs.folderTotal
    const fixed = total === null ? 0 : Math.max(0, total - [...rowIds].filter(id => costs.live.has(id)).reduce((sum, id) => sum + (costs.items.get(id) ?? 0), 0))
    /** The MCP header on Global: the stored costs of all servers, dim and unsigned; empty when none is known. */
    const mcpKnown = controllable.filter(m => costs.items.has(`mcp:${m.name}`))
    const mcpGlobal = mcpKnown.length ? formatTokens(mcpKnown.reduce((sum, m) => sum + (costs.items.get(`mcp:${m.name}`) ?? 0), 0)) : ''

    /** The filter of the pane. */
    const filter = (await $.state.get(FILTER)).value ?? 'all'
    /** The stored order and visible ids; an empty order is sorted now and kept for the next press, in each section: On rows first, then Off, stable inside each group. */
    let order: string[] = (await $.state.get(ORDER)).value ?? []
    let visible: string[] = (await $.state.get(SHOWN)).value ?? []
    /** The row ids of this drawing, to tell a late row from the stored sort. */
    const ids = [rows, pluginList, mcpList, skillList, memoryList, agentList].flatMap(section => section.map(r => r.id)).sort().join('\n')
    if (!order.length && lastSort && lastSort.scope === scope && lastSort.filter === filter && lastSort.ids === ids) {
      order = lastSort.order
      visible = lastSort.shown
    } else if (!order.length) {
      /** Each section with its On rows first, then its Off rows, each group in today's order. */
      const sorted = [rows, pluginList, mcpList, skillList, memoryList, agentList].map(section => [...section.filter(r => r.on), ...section.filter(r => !r.on)])
      order = sorted.flat().map(r => r.id)
      visible = sorted.flat().filter(r => filter === 'all' || (filter === 'on') === r.on).map(r => r.id)
      if (started === generation) lastSort = { order, shown: visible, scope, filter, ids }
    }
    /** The position of each stored id; a row that is not stored comes after the stored ones and is visible only under All. */
    const place = new Map(order.map((id, i) => [id, i]))
    /** The ids that the sort kept under the filter. */
    const keep = new Set(visible)
    /** The entries of a section in the stored order, without those the sort hid. */
    const arrange = (section: Entry[]) =>
      section
        .filter(r => (place.has(r.id) ? keep.has(r.id) : filter === 'all'))
        .map((r, i) => [r, place.get(r.id) ?? order.length + i] as const)
        .sort((a, b) => a[1] - b[1])
        .map(([r]) => r)
    /** The entries each section draws now. */
    const modsShown = arrange(rows)
    const pluginsShown = arrange(pluginList)
    const mcpShown = arrange(mcpList)
    const skillsShown = arrange(skillList)
    const memoryShown = arrange(memoryList)
    const agentsShown = arrange(agentList)
    /** The controls width of every row: the widest need among the drawn rows, at least 6 cells. */
    const cw = Math.max(6, ...[modsShown, pluginsShown, mcpShown, skillsShown, memoryShown, agentsShown].flat().map(r => r.w))
    /** The `[cost id, on]` pairs of the entries, for a subtotal. */
    const pairs = (section: Entry[]): [string, boolean][] => section.map(r => [r.cid, r.on])

    /** The tabs with their totals, the filter, the sections that have rows and the footer line. */
    return (
      <Box flexDirection="column" width={cols}>
        <Tabs scope={scope} folder={folder} global={total === null ? null : globalTotal(fixed, costs.items, globalOn)} folderTotal={total} width={cols} desktop={desktop} ui={ui} />
        <Filter value={filter} width={cols} desktop={desktop} ui={ui} />
        {modsShown.length ? <Header label="Claude Mods" subtotal={subtotal(pairs(modsShown))} desktop={desktop} ui={ui} /> : null}
        {modsShown.map(r => r.el(cw))}
        {pluginsShown.length ? <Header label="Plugins" subtotal={subtotal(pairs(pluginsShown))} desktop={desktop} ui={ui} /> : null}
        {pluginsShown.map(r => r.el(cw))}
        {mcpShown.length ? <Header label="MCP Servers" subtotal={scope === 'global' ? mcpGlobal : subtotal(pairs(mcpShown))} desktop={desktop} ui={ui} /> : null}
        {mcpShown.map(r => r.el(cw))}
        {skillsShown.length ? <Header label="Skills" subtotal={subtotal(pairs(skillsShown))} desktop={desktop} ui={ui} /> : null}
        {skillsShown.map(r => r.el(cw))}
        {memoryShown.length ? <Header label="Memory" subtotal={formatTokens(memoryShown.reduce((sum, r) => sum + (r.tokens ?? 0), 0))} desktop={desktop} ui={ui} /> : null}
        {memoryShown.map(r => r.el(cw))}
        {agentsShown.length ? <Header label="Agents" subtotal={formatTokens(agentsShown.reduce((sum, r) => sum + (r.tokens ?? 0), 0))} desktop={desktop} ui={ui} /> : null}
        {agentsShown.map(r => r.el(cw))}
        <Box marginTop={1}>
          <Text dimColor wrap="wrap">
            {`Global changes every folder. ${folder} changes only this folder.`}
          </Text>
        </Box>
      </Box>
    )
  })
}
