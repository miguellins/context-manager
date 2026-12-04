import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { costText, formatTokens, globalTotal, readCosts } from './costs'

/** A breakdown with the given pieces; categories default to a system prompt, a messages row and free space. */
function breakdown(extra: Record<string, unknown>) {
  return {
    categories: [
      { name: 'System prompt', tokens: 1000, color: '', isDeferred: false, kind: 'used' },
      { name: 'MCP tools', tokens: 500, color: '', isDeferred: false, kind: 'used' },
      { name: 'Messages', tokens: 9000, color: '', isDeferred: false, kind: 'used' },
      { name: 'Free space', tokens: 50000, color: '', isDeferred: false, kind: 'free' },
      { name: 'Autocompact buffer', tokens: 3000, color: '', isDeferred: false, kind: 'buffer' },
      { name: 'MCP tools (deferred)', tokens: 700, color: '', isDeferred: true, kind: 'deferred' },
    ],
    mcpTools: [],
    agents: [],
    memoryFiles: [],
    ...extra,
  }
}

/** A hand-made `$` whose `session.usage` answers the breakdown (or throws on `'throw'`) and whose `store` is the returned map. */
function setup(usage: unknown, store: Record<string, unknown> = {}) {
  const $ = {
    session: {
      usage: async () => {
        if (usage === 'throw') throw new Error('no session')
        return { startedAt: 0, context: { window: 1, breakdown: usage }, rateLimits: [] }
      },
    },
    store: {
      get: async (key: string) => store[key],
      set: async (key: string, value: unknown) => {
        store[key] = value
      },
    },
  } as unknown as EngineInterface
  return { $, store }
}

test('formatTokens and costText', async () => {
  expect(formatTokens(800)).toBe('800')
  expect(formatTokens(1234)).toBe('1.2k')
  expect(formatTokens(22149)).toBe('22.1k')
  expect(costText(undefined, true)).toBe('')
  expect(costText(1200, true)).toBe('-1.2k')
  expect(costText(1200, false)).toBe('+1.2k')
})

test('MCP tools sum per server; the folder total skips the messages row', async () => {
  const { $, store } = setup(
    breakdown({
      mcpTools: [
        { name: 'mcp__ctx__a', serverName: 'ctx', tokens: 300, isLoaded: true },
        { name: 'mcp__ctx__b', serverName: 'ctx', tokens: 200, isLoaded: true },
        { name: 'mcp__ctx__c', serverName: 'ctx', tokens: 999, isLoaded: false },
      ],
    }),
  )
  const costs = await readCosts($)
  expect(costs.items.get('mcp:ctx')).toBe(500)
  expect(costs.folderTotal).toBe(1500)
  expect(store.costs).toEqual({ 'mcp:ctx': 500 })
})

test('a plugin sums its skills, agents and servers; same-named user skills stay separate', async () => {
  const { $ } = setup(
    breakdown({
      skills: {
        totalSkills: 3,
        includedSkills: 3,
        tokens: 0,
        skillFrontmatter: [
          { name: 'a', source: 'plugin', pluginName: 'p', tokens: 10 },
          { name: 'a', source: 'userSettings', tokens: 7 },
          { name: 'b', source: 'plugin', pluginName: 'p', tokens: 20 },
        ],
      },
      agents: [
        { agentType: 'p:rev', source: 'plugin', tokens: 40 },
        { agentType: 'mine', source: 'userSettings', tokens: 5 },
      ],
      mcpTools: [{ name: 'mcp__plugin_p_s__t', serverName: 'plugin:p:s', tokens: 100, isLoaded: true }],
      memoryFiles: [{ path: '/r/CLAUDE.md', type: 'Project', tokens: 60 }],
    }),
  )
  const { items } = await readCosts($)
  expect(items.get('plugin:p')).toBe(170)
  expect(items.get('skill:a')).toBe(7)
  expect(items.get('agent:mine')).toBe(5)
  expect(items.get('memory:/r/CLAUDE.md')).toBe(60)
  expect(items.has('mcp:plugin:p:s')).toBe(false)
})

test('stored costs survive and live ones overwrite them', async () => {
  const { $, store } = setup(breakdown({ memoryFiles: [{ path: '/x', type: 'User', tokens: 9 }] }), { costs: { 'skill:old': 4, 'memory:/x': 1 } })
  const { items } = await readCosts($)
  expect(items.get('skill:old')).toBe(4)
  expect(items.get('memory:/x')).toBe(9)
  expect(store.costs).toEqual({ 'skill:old': 4, 'memory:/x': 9 })
})

test('an error or a missing breakdown returns the stored map and a null total', async () => {
  const { $ } = setup('throw', { costs: { 'skill:old': 4 } })
  const costs = await readCosts($)
  expect(costs.folderTotal).toBeNull()
  expect(costs.items.get('skill:old')).toBe(4)
})

test('no breakdown gives a null total', async () => {
  const { $ } = setup(undefined)
  expect((await readCosts($)).folderTotal).toBeNull()
})

test('globalTotal adds the stored costs of the ids that are on', async () => {
  const items = new Map([['a', 10], ['b', 20]])
  expect(globalTotal(100, items, ['a', 'c'])).toBe(110)
})

test('readCosts calls store.set only when the stored map changed', async () => {
  const { $, store } = setup(breakdown({ memoryFiles: [{ path: '/x', type: 'User', tokens: 9 }] }), { costs: { 'memory:/x': 9, 'skill:old': 4 } })
  let sets = 0
  const set = $.store.set.bind($.store)
  $.store.set = (async (k: string, v: unknown) => {
    sets++
    return set(k, v)
  }) as never
  await readCosts($)
  expect(sets, 'unchanged').toBe(0)
  store.costs = { 'memory:/x': 1 }
  await readCosts($)
  expect(sets, 'changed').toBe(1)
})
