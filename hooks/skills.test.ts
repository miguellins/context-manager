import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { listSkills, pluginSkills, setSkill } from './skills'

/** A hand-made `$` over an in-memory file map; home `/h`, repo root `/r`. `dirs` maps a folder to its entry names. */
function fake(files: Record<string, string>, dirs: Record<string, string[]>) {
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
      list: async (path: string) => {
        const names = dirs[path.replace(/\/+$/, '')]
        if (!names) throw new Error(`ENOENT ${path}`)
        return names.map(name => ({ name, kind: name.includes('.') ? 'file' : 'dir', size: 0, mtimeMs: 0, isLink: false }))
      },
    },
  } as unknown as EngineInterface
}

test('two folders with the same skill name give one item; a missing description is empty', async () => {
  const files = {
    '/h/.claude/skills/ui-taste/SKILL.md': '---\nname: ui-taste\ndescription: "Better UI taste"\n---\nbody',
    '/r/.claude/skills/ui-taste/SKILL.md': '---\ndescription: other\n---\n',
    '/r/.claude/skills/plain/SKILL.md': 'no frontmatter',
  }
  const dirs = { '/h/.claude/skills': ['ui-taste'], '/r/.claude/skills': ['ui-taste', 'plain'] }
  const list = await listSkills(fake(files, dirs), 'folder')
  expect(list.map(s => s.name).sort()).toEqual(['plain', 'ui-taste'])
  expect(list.find(s => s.name === 'plain')?.description).toBe('')
  expect(list.find(s => s.name === 'ui-taste')?.description).toBe('Better UI taste')
})

test('a missing skills folder gives no skills', async () => {
  expect(await listSkills(fake({}, {}), 'global')).toEqual([])
})

test('enabled follows skillOverrides: global file, then the folder file wins on the folder tab', async () => {
  const files = {
    '/h/.claude/skills/a/SKILL.md': 'x',
    '/h/.claude/skills/b/SKILL.md': 'x',
    '/h/.claude/settings.json': JSON.stringify({ skillOverrides: { a: 'off' } }),
    '/r/.claude/settings.local.json': JSON.stringify({ skillOverrides: { b: 'off' } }),
  }
  const dirs = { '/h/.claude/skills': ['a', 'b'] }
  const on = async (scope: 'global' | 'folder') => Object.fromEntries((await listSkills(fake(files, dirs), scope)).map(s => [s.name, s.enabled]))
  expect(await on('global')).toEqual({ a: false, b: true })
  expect(await on('folder')).toEqual({ a: false, b: false })
})

test('setSkill writes off, and removes the empty skillOverrides on on', async () => {
  const files: Record<string, string> = {}
  const $ = fake(files, {})
  const path = '/r/.claude/settings.local.json'
  expect(await setSkill($, 'folder', 'ui-taste', false)).toBe(true)
  expect(JSON.parse(files[path] ?? '')).toEqual({ skillOverrides: { 'ui-taste': 'off' } })
  expect(await setSkill($, 'folder', 'ui-taste', true)).toBe(true)
  expect(JSON.parse(files[path] ?? '')).toEqual({})
  await setSkill($, 'global', 'x', false)
  expect(JSON.parse(files['/h/.claude/settings.json'] ?? '')).toEqual({ skillOverrides: { x: 'off' } })
})

test('pluginSkills lists the folders under skills, and none when absent', async () => {
  const $ = fake({}, { '/p/a/skills': ['one', 'two'] })
  expect(await pluginSkills($, '/p/a')).toEqual(['one', 'two'])
  expect(await pluginSkills($, '/p/none')).toEqual([])
  expect(await pluginSkills($, '')).toEqual([])
})

test('Global lists only ~/.claude/skills; the folder tab also lists the repo skills', async () => {
  const files = { '/h/.claude/skills/g/SKILL.md': 'x', '/r/.claude/skills/r/SKILL.md': 'x' }
  const dirs = { '/h/.claude/skills': ['g'], '/r/.claude/skills': ['r'] }
  expect((await listSkills(fake(files, dirs), 'global')).map(s => s.name)).toEqual(['g'])
  expect((await listSkills(fake(files, dirs), 'folder')).map(s => s.name).sort()).toEqual(['g', 'r'])
})

test('folder On writes "on" while the user file says off, and deletes the key when it does not', async () => {
  const files: Record<string, string> = { '/h/.claude/settings.json': JSON.stringify({ skillOverrides: { a: 'off' } }) }
  const $ = fake(files, {})
  const path = '/r/.claude/settings.local.json'
  await setSkill($, 'folder', 'a', true)
  expect(JSON.parse(files[path] ?? '')).toEqual({ skillOverrides: { a: 'on' } })
  await setSkill($, 'folder', 'b', false)
  await setSkill($, 'folder', 'b', true)
  expect(JSON.parse(files[path] ?? '')).toEqual({ skillOverrides: { a: 'on' } })
})

test('pluginSkills skips plain files', async () => {
  expect(await pluginSkills(fake({}, { '/p/a/skills': ['one', 'README.md'] }), '/p/a')).toEqual(['one'])
})

test('a folder without SKILL.md is not a skill; an empty global description is kept over the repo copy', async () => {
  const files = { '/h/.claude/skills/g/SKILL.md': 'no frontmatter', '/r/.claude/skills/g/SKILL.md': '---\ndescription: repo\n---\n' }
  const dirs = { '/h/.claude/skills': ['g', 'empty'], '/r/.claude/skills': ['g'] }
  const list = await listSkills(fake(files, dirs), 'folder')
  expect(list.map(s => s.name)).toEqual(['g'])
  expect(list[0]?.description).toBe('')
})

test('id is the frontmatter name, else the folder name; manual follows disable-model-invocation', async () => {
  const files = {
    '/h/.claude/skills/skill-creator-anthropic/SKILL.md': '---\nname: skill-creator\ndescription: x\n---\n',
    '/h/.claude/skills/kaizen/SKILL.md': '---\nname: kaizen\ndisable-model-invocation: true\n---\n',
    '/h/.claude/skills/plain/SKILL.md': 'no frontmatter',
  }
  const dirs = { '/h/.claude/skills': ['skill-creator-anthropic', 'kaizen', 'plain'] }
  const by = Object.fromEntries((await listSkills(fake(files, dirs), 'global')).map(s => [s.name, s]))
  expect(by['skill-creator-anthropic']).toMatchObject({ id: 'skill-creator', manual: false })
  expect(by.kaizen).toMatchObject({ id: 'kaizen', manual: true })
  expect(by.plain).toMatchObject({ id: 'plain', manual: false })
})
