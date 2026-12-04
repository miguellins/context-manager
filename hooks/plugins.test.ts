import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { globalEnabled, listPlugins, pluginKeyOf, setGlobalPlugin, setRepoPlugin } from './plugins'

/** A hand-made `$` over an in-memory file map; the home folder is `/h`, the repo root `/r`. */
function fake(files: Record<string, string>) {
  return {
    plugin: { root: '/h/.claude/mods/context-manager' },
    session: { cwd: async () => '/r' },
    clock: { now: async () => 0 },
    process: { run: async () => ({ exitCode: 128, stdout: '', stderr: '' }) },
    fs: {
      exists: async (path: string) => path in files,
      read: async (path: string) => {
        if (!(path in files)) throw new Error(`ENOENT ${path}`)
        return files[path]
      },
      write: async (path: string, text: string) => {
        files[path] = text
      },
    },
  } as unknown as EngineInterface
}

const installed = '/h/.claude/plugins/installed_plugins.json'
const entry = (installPath: string) => [{ scope: 'user', installPath, version: '1.0.0' }]

test('listPlugins gives the local scope precedence over the user scope', async () => {
  const files: Record<string, string> = {
    [installed]: JSON.stringify({ version: 2, plugins: { 'a@m': entry('/c/a'), 'b@m': entry('/c/b') } }),
    '/c/a/.claude-plugin/plugin.json': JSON.stringify({ name: 'a', description: 'Plugin A' }),
    '/h/.claude/settings.json': JSON.stringify({ enabledPlugins: { 'a@m': true } }),
    '/r/.claude/settings.local.json': JSON.stringify({ enabledPlugins: { 'a@m': false } }),
  }
  expect(await listPlugins(fake(files))).toEqual([
    { key: 'a@m', name: 'a', description: 'Plugin A', source: 'local', enabled: false, installPath: '/c/a' },
    { key: 'b@m', name: 'b', description: '', source: 'user', enabled: true, installPath: '/c/b' },
  ])
})

/** listPlugins over one installed entry with no enabledPlugins key anywhere. */
async function unsetEnabled(scope: string, projectPath?: string) {
  const files: Record<string, string> = {
    [installed]: JSON.stringify({ version: 2, plugins: { 'a@m': [{ scope, installPath: '/c/a', version: '1.0.0', projectPath }] } }),
  }
  return (await listPlugins(fake(files)))[0]?.enabled
}

test('listPlugins shows a project-scope install for another path as Off', async () => {
  expect(await unsetEnabled('project', '/other')).toBe(false)
})

test('listPlugins shows a project-scope install for this repo as On', async () => {
  expect(await unsetEnabled('project', '/r')).toBe(true)
})

test('listPlugins shows a user-scope install with no entry as On', async () => {
  expect(await unsetEnabled('user')).toBe(true)
})

test('pluginKeyOf returns null for a name that is not installed', async () => {
  const files: Record<string, string> = { [installed]: JSON.stringify({ version: 2, plugins: { 'a@m': entry('/c/a') } }) }
  expect(await pluginKeyOf(fake(files), 'a')).toBe('a@m')
  expect(await pluginKeyOf(fake(files), 'zzz')).toBeNull()
})

test('setRepoPlugin keeps the permissions key of settings.local.json', async () => {
  const p = '/r/.claude/settings.local.json'
  const files: Record<string, string> = { [p]: JSON.stringify({ permissions: { allow: ['Bash(ls)'] } }) }
  expect(await setRepoPlugin(fake(files), 'a@m', false)).toBe(true)
  expect(JSON.parse(files[p] ?? '')).toEqual({ permissions: { allow: ['Bash(ls)'] }, enabledPlugins: { 'a@m': false } })
})

test('setRepoPlugin deletes the entry when the new state equals the global one', async () => {
  const p = '/r/.claude/settings.local.json'
  const files: Record<string, string> = {
    [installed]: JSON.stringify({ version: 2, plugins: { 'a@m': entry('/c/a') } }),
    '/h/.claude/settings.json': JSON.stringify({ enabledPlugins: { 'a@m': true } }),
    [p]: JSON.stringify({ permissions: {}, enabledPlugins: { 'a@m': false } }),
  }
  expect(await setRepoPlugin(fake(files), 'a@m', true)).toBe(true)
  expect(JSON.parse(files[p] ?? '')).toEqual({ permissions: {} })
  expect(await setRepoPlugin(fake(files), 'a@m', false)).toBe(true)
  expect(JSON.parse(files[p] ?? '').enabledPlugins).toEqual({ 'a@m': false })
})

test('setGlobalPlugin writes the user file and keeps its other keys', async () => {
  const p = '/h/.claude/settings.json'
  const files: Record<string, string> = { [p]: JSON.stringify({ theme: 'dark', enabledPlugins: { 'b@m': true } }) }
  expect(await setGlobalPlugin(fake(files), 'a@m', false)).toBe(true)
  expect(JSON.parse(files[p] ?? '')).toEqual({ theme: 'dark', enabledPlugins: { 'b@m': true, 'a@m': false } })
  const fresh: Record<string, string> = {}
  expect(await setGlobalPlugin(fake(fresh), 'a@m', false)).toBe(true)
  expect(JSON.parse(fresh[p] ?? '')).toEqual({ enabledPlugins: { 'a@m': false } })
})

test('setGlobalPlugin returns false and writes nothing for a file that does not parse', async () => {
  const p = '/h/.claude/settings.json'
  const files: Record<string, string> = { [p]: '{bad' }
  expect(await setGlobalPlugin(fake(files), 'a@m', false)).toBe(false)
  expect(files[p]).toBe('{bad')
})

test('globalEnabled reads the user file, else the install scope', async () => {
  const files: Record<string, string> = {
    [installed]: JSON.stringify({ version: 2, plugins: { 'a@m': entry('/c/a'), 'b@m': [{ scope: 'project', projectPath: '/other' }] } }),
    '/h/.claude/settings.json': JSON.stringify({ enabledPlugins: { 'a@m': false } }),
  }
  expect(await globalEnabled(fake(files), 'a@m')).toBe(false)
  expect(await globalEnabled(fake(files), 'b@m')).toBe(false)
  expect(await globalEnabled(fake(files), 'zzz@m')).toBe(true)
})
