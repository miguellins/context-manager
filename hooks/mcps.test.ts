import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { homeOf, initHome } from './mods'
import { isRepoOff, listMcps, noteServer, saveSeen, seen, setRepoMcp } from './mcps'

const switches = '/h/.claude/mods/repo-switches.json'

/** A hand-made `$` over an in-memory file map; home `/h`, repo root `/r`, and the given tool names. Records every path read. */
function fake(files: Record<string, string>, tools: string[] = [], reads: string[] = []) {
  return {
    plugin: { root: '/h/.claude/mods/context-manager' },
    session: { cwd: async () => '/r' },
    clock: { now: async () => 0 },
    tool: { list: async () => tools.map(name => ({ name, description: '', mcp: name.startsWith('mcp__') })) },
    process: { run: async () => ({ exitCode: 128, stdout: '', stderr: '' }) },
    fs: {
      exists: async (path: string) => {
        reads.push(path)
        return path in files
      },
      read: async (path: string) => {
        reads.push(path)
        if (!(path in files)) throw new Error(`ENOENT ${path}`)
        return files[path]
      },
      write: async (path: string, text: string) => {
        files[path] = text
      },
    },
  } as unknown as EngineInterface
}

test('a name in another repo mcpOff is enabled here', async () => {
  const files = { [switches]: JSON.stringify({ '/other': { mcpOff: ['s1'] } }) }
  const $ = fake(files, ['mcp__s1__t'])
  expect(await isRepoOff($, 's1')).toBe(false)
  expect((await listMcps($)).find(m => m.name === 's1')?.enabled).toBe(true)
})

test('setRepoMcp(false) turns a server off here and keeps other repos', async () => {
  const files: Record<string, string> = { [switches]: JSON.stringify({ '/other': { mcpOff: ['s1'] } }) }
  const $ = fake(files)
  expect(await setRepoMcp($, 's2', false)).toBe(true)
  expect(await isRepoOff($, 's2')).toBe(true)
  expect(JSON.parse(files[switches] ?? '')['/other']).toEqual({ mcpOff: ['s1'] })
  expect(await setRepoMcp($, 's2', true)).toBe(true)
  expect(await isRepoOff($, 's2')).toBe(false)
})

test('a held server with no tools still lists, off and controllable', async () => {
  const files = { [switches]: JSON.stringify({ '/r': { mcpOff: ['plugin:x:x'] } }) }
  const list = await listMcps(fake(files))
  expect(list).toEqual([{ name: 'plugin:x:x', label: 'X', provider: 'x', enabled: false, controllable: true, tools: [] }])
})

test('noteServer makes a server controllable; a tool-only server is not', async () => {
  noteServer('plugin:ctx:ctx', { plugin: 'ctx', tier: 'user' } as never)
  const list = await listMcps(fake({}, ['mcp__plugin:ctx:ctx__q', 'mcp__solo__a', 'mcp__solo__b']))
  expect(list.find(m => m.name === 'plugin:ctx:ctx')).toMatchObject({ provider: 'ctx', controllable: true })
  expect(list.find(m => m.name === 'solo')).toEqual({ name: 'solo', label: 'Solo', provider: '', enabled: true, controllable: false, tools: ['a', 'b'] })
})

test('no call reads ~/.claude.json', async () => {
  const reads: string[] = []
  await listMcps(fake({}, ['mcp__a__t'], reads))
  await isRepoOff(fake({}, [], reads), 'a')
  expect(reads.some(p => p.endsWith('/.claude.json'))).toBe(false)
})

test('a tool prefix joins the seen server with the same normalized name', async () => {
  noteServer('plugin:context7:context7', { plugin: 'context7', tier: 'user' } as never)
  const list = await listMcps(fake({}, ['mcp__plugin_context7_context7__query-docs']))
  const hits = list.filter(m => m.name.includes('context7'))
  expect(hits).toEqual([{ name: 'plugin:context7:context7', label: 'Context7', provider: 'context7', enabled: true, controllable: true, tools: ['query-docs'] }])
})

test('a claude.ai connector shows its app name and source, not the id', async () => {
  const id = '1a59c906-04da-521d-bda7-7f71b9f9e01c'
  const item = (await listMcps(fake({}, [`mcp__${id}__get_spreadsheet`]))).find(m => m.name === id)
  expect(item).toMatchObject({ label: 'Google Sheets', provider: 'claude.ai connector' })
})

test('a plugin loaded from its source folder still keeps state under $HOME', async () => {
  const $ = { plugin: { root: '/src/Mods/plugins/context-manager' }, env: { get: async () => '/Users/me' } } as unknown as EngineInterface
  await initHome($)
  expect(homeOf($)).toBe('/Users/me')
})

test('the panel and the mcp.connect hook use the same file, even when the hook runs before session.start', async () => {
  const files: Record<string, string> = {}
  const base = fake(files) as unknown as Record<string, unknown>
  const withHome = { ...base, plugin: { root: '/src/Mods/plugins/context-manager' }, env: { get: async () => '/Users/me' } } as unknown as EngineInterface
  const noHome = { ...base, plugin: { root: '/src/Mods/plugins/context-manager' } } as unknown as EngineInterface
  await initHome(noHome)
  await setRepoMcp(withHome, 'plugin:context7:context7', false)
  expect(Object.keys(files)).toEqual(['/Users/me/.claude/mods/repo-switches.json'])
  await initHome(noHome)
  expect(await isRepoOff(withHome, 'plugin:context7:context7')).toBe(true)
})

test('a server seen before a reload stays listed from session state', async () => {
  const state: Record<string, unknown> = {}
  const withState = (tools: string[]) =>
    ({
      ...(fake({}, tools) as unknown as Record<string, unknown>),
      state: {
        get: async (ref: { key: string }) => ({ value: state[ref.key], version: 0 }),
        set: async (ref: { key: string }, value: unknown) => {
          state[ref.key] = value
        },
      },
    }) as unknown as EngineInterface
  noteServer('claude-artifacts', { tier: 'user' } as never)
  await saveSeen(withState([]))
  seen.clear()
  const list = await listMcps(withState(['mcp__claude-artifacts__read']))
  expect(list.find(m => m.name === 'claude-artifacts')).toMatchObject({ controllable: true, tools: ['read'] })
})

test('listMcps works when $ has no state', async () => {
  seen.clear()
  expect((await listMcps(fake({}, ['mcp__solo__a']))).find(m => m.name === 'solo')?.controllable).toBe(false)
})

test('a plugin server known only from its tools keeps its id, source and switch', async () => {
  const list = await listMcps(fake({}, ['mcp__plugin_zeta_zeta__query-docs']))
  expect(list.find(m => m.name === 'plugin:zeta:zeta')).toEqual({
    name: 'plugin:zeta:zeta',
    label: 'Zeta',
    provider: 'zeta',
    enabled: true,
    controllable: true,
    tools: ['query-docs'],
  })
})
