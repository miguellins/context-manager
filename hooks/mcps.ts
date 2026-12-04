import type { EngineInterface, Origin } from 'claude-code'
import { editJson, readJson, repoRoot } from './repo'
import { connectorName, isIdServer } from './connectors'
import { ensureHome, homeOf } from './mods'

/** A row for one MCP server; `controllable` is false for a server known only from its tools. */
export type McpItem = { name: string; label: string; provider: string; enabled: boolean; controllable: boolean; tools: string[] }

/** Servers that `mcp.connect` raised in this session: name to a short provider label. */
export const seen = new Map<string, string>()

/** Remembers a server from the `mcp.connect` hook; stores the plugin name (`mcp:<server>` for a settings server). */
export function noteServer(name: string, provider: Origin) {
  seen.set(name, provider.plugin || `mcp:${name}`)
}

/** The state key of `seen`: session state survives a hot reload, the module Map does not. */
const SERVERS = { plugin: 'context-manager', key: 'servers' } as const

/** Writes `seen` to session state; an error is ignored, so the mcpOff check still runs. */
export async function saveSeen($: EngineInterface) {
  try {
    await $.state.set(SERVERS, Object.fromEntries(seen))
  } catch {
    return
  }
}

/** Adds the servers in session state to `seen`; a `$` with no state adds none. */
async function restoreSeen($: EngineInterface) {
  try {
    const saved = (await $.state.get(SERVERS)).value ?? {}
    for (const [name, provider] of Object.entries(saved)) if (!seen.has(name)) seen.set(name, provider)
  } catch {
    return
  }
}

/** The per-repository switches file. */
function switchesPath($: EngineInterface) {
  return `${homeOf($)}/.claude/mods/repo-switches.json`
}

/** The server names in this repo's `mcpOff` list. */
async function offList($: EngineInterface): Promise<string[]> {
  await ensureHome($)
  const entry = (await readJson($, switchesPath($)))?.[await repoRoot($)]
  const list = entry && typeof entry === 'object' ? (entry as { mcpOff?: unknown }).mcpOff : undefined
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []
}

/** True when the server is in this repo's `mcpOff` list. */
export async function isRepoOff($: EngineInterface, server: string): Promise<boolean> {
  return (await offList($)).includes(server)
}

/** Replaces every character outside A-Z, a-z, 0-9, `_` and `-` with `_`, as the engine does in tool names. */
export function normalizeServer(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, '_')
}

/** A plugin server known only from its tool prefix: `plugin_<plugin>_<server>` becomes `plugin:<plugin>:<server>`. */
function fromPluginPrefix(prefix: string): string {
  const m = /^plugin_([^_]+)_(.+)$/.exec(prefix)
  return m ? `plugin:${m[1]}:${m[2]}` : prefix
}

/** The source of a server that `mcp.connect` has not raised in this session. */
function providerOf(name: string): string {
  return isIdServer(name) ? 'claude.ai connector' : (/^plugin:([^:]+):/.exec(name)?.[1] ?? '')
}

/** Every known server, sorted by name, with its tool names; a tool prefix joins a known server by its normalized name. */
export async function listMcps($: EngineInterface): Promise<McpItem[]> {
  await restoreSeen($)
  const off = await offList($)
  const known = new Set([...seen.keys(), ...off])
  const tools = new Map<string, string[]>()
  for (const t of await $.tool.list()) {
    const m = /^mcp__(.+?)__(.+)$/.exec(t.name)
    if (!m?.[1] || !m[2]) continue
    const key = [...known].find(k => normalizeServer(k) === m[1]) ?? fromPluginPrefix(m[1])
    tools.set(key, [...(tools.get(key) ?? []), m[2]])
  }
  const names = new Set([...known, ...tools.keys()])
  return [...names].sort().map(name => ({
    name,
    label: connectorName(normalizeServer(name), tools.get(name)?.[0] ?? ''),
    provider: seen.get(name) ?? providerOf(name),
    enabled: !off.includes(name),
    controllable: seen.has(name) || off.includes(name) || /^plugin:[^:]+:.+$/.test(name),
    tools: tools.get(name) ?? [],
  }))
}

/** Adds or removes the server in this repo's `mcpOff`, keeping other repos; false when the file does not parse. */
export async function setRepoMcp($: EngineInterface, name: string, enabled: boolean): Promise<boolean> {
  await ensureHome($)
  const root = await repoRoot($)
  return editJson($, switchesPath($), json => {
    const entry = { ...((json[root] as Record<string, unknown> | undefined) ?? {}) }
    const list = (Array.isArray(entry.mcpOff) ? (entry.mcpOff as string[]) : []).filter(x => x !== name)
    if (!enabled) list.push(name)
    entry.mcpOff = list
    json[root] = entry
  })
}
