import type { EngineInterface } from 'claude-code'

/** Token cost per item id (`live` holds the ids present in the live breakdown) (`plugin:<name>` without the `@marketplace` suffix, `mcp:<server>`, `skill:<name>`, `agent:<type>`, `memory:<path>`) and the fixed total of this folder (null when unknown). */
export type Costs = { items: Map<string, number>; folderTotal: number | null; live: Set<string>; memory: { path: string; tokens: number }[]; agents: { type: string; tokens: number }[] }

/** The store key that holds the last known cost of each id. */
const KEY = 'costs'

/** Tokens as text: the integer under 1000, else one decimal and `k`. */
export function formatTokens(n: number): string {
  return n < 1000 ? String(Math.round(n)) : `${(n / 1000).toFixed(1)}k`
}

/** The cost column text: `-1.2k` when on, `+1.2k` when off, empty when unknown. */
export function costText(cost: number | undefined, on: boolean): string {
  return cost === undefined ? '' : `${on ? '-' : '+'}${formatTokens(cost)}`
}

/** The total under Global: the fixed part of the folder total plus the stored costs of the ids that are on globally. */
export function globalTotal(fixed: number, items: Map<string, number>, globalOn: string[]): number {
  return globalOn.reduce((sum, id) => sum + (items.get(id) ?? 0), fixed)
}

/** The stored id to tokens map, or an empty one when the store is missing or fails. */
async function stored($: EngineInterface): Promise<Record<string, number>> {
  try {
    const value = await $.store.get(KEY)
    return value && typeof value === 'object' ? { ...(value as Record<string, number>) } : {}
  } catch {
    return {}
  }
}

/** Adds `n` tokens to `id` in `map`. */
function add(map: Map<string, number>, id: string, n: number) {
  map.set(id, (map.get(id) ?? 0) + n)
}

/** Reads the live breakdown, stores the cost of each id and returns stored and live costs together; on an error, the stored ones with a null total. */
export async function readCosts($: EngineInterface): Promise<Costs> {
  const old = await stored($)
  try {
    const breakdown = (await $.session.usage({ breakdown: 'summary' })).context.breakdown
    if (!breakdown) return { items: new Map(Object.entries(old)), folderTotal: null, live: new Set(), memory: [], agents: [] }
    const live = new Map<string, number>()
    for (const t of breakdown.mcpTools) {
      if (!t.isLoaded) continue
      const plugin = /^plugin:([^:]+):/.exec(t.serverName)?.[1]
      add(live, plugin ? `plugin:${plugin}` : `mcp:${t.serverName}`, t.tokens)
    }
    for (const s of breakdown.skills?.skillFrontmatter ?? []) {
      if (s.pluginName) add(live, `plugin:${s.pluginName}`, s.tokens)
      else add(live, `skill:${s.name}`, s.tokens)
    }
    /** The agents that belong to no plugin, listed in the Agents section. */
    const agents: Costs['agents'] = []
    for (const a of breakdown.agents) {
      const plugin = a.source === 'plugin' ? /^([^:]+):/.exec(a.agentType)?.[1] : undefined
      if (plugin) add(live, `plugin:${plugin}`, a.tokens)
      else {
        add(live, `agent:${a.agentType}`, a.tokens)
        agents.push({ type: a.agentType, tokens: a.tokens })
      }
    }
    for (const m of breakdown.memoryFiles) add(live, `memory:${m.path}`, m.tokens)
    /** The engine has no kind for messages, so that row is matched by its name `Messages`. */
    const folderTotal = breakdown.categories.filter(c => c.kind === 'used' && c.name !== 'Messages').reduce((sum, c) => sum + c.tokens, 0)
    const merged = { ...old, ...Object.fromEntries(live) }
    if (Object.entries(merged).some(([id, n]) => old[id] !== n)) await $.store.set(KEY, merged)
    return { items: new Map(Object.entries(merged)), folderTotal, live: new Set(live.keys()), memory: breakdown.memoryFiles.map(m => ({ path: m.path, tokens: m.tokens })), agents }
  } catch {
    return { items: new Map(Object.entries(old)), folderTotal: null, live: new Set(), memory: [], agents: [] }
  }
}
