import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { editJson, repoRoot } from './repo'

type Run = { exitCode: number; stdout: string; stderr: string }

/**
 * A hand-made `$`: the test `$` of the engine exposes no fs or process, and a hook's `$` is
 * refused calls its module does not make. `reads` overrides what fs.read returns, in order.
 */
function fake(files: Record<string, string>, opts: { cwd?: string; run?: Run; reads?: string[]; list?: string[]; now?: number } = {}) {
  const ran: string[][] = []
  const inits: unknown[] = []
  const reads = [...(opts.reads ?? [])]
  const $ = {
    session: { cwd: async () => opts.cwd ?? '/r' },
    clock: { now: async () => opts.now ?? Date.UTC(2026, 11, 3, 10, 0, 0) },
    process: {
      run: async (argv: string[], init?: unknown) => {
        ran.push([...argv])
        inits.push(init)
        return opts.run ?? { exitCode: 0, stdout: '', stderr: '' }
      },
    },
    fs: {
      exists: async (path: string) => path in files,
      read: async (path: string) => {
        if (!(path in files)) throw new Error(`ENOENT ${path}`)
        return reads.length ? reads.shift() : files[path]
      },
      write: async (path: string, text: string) => {
        files[path] = text
      },
      list: async () => (opts.list ?? []).map(name => ({ name, kind: 'file', size: 1, isLink: false })),
    },
  } as unknown as EngineInterface
  return { $, ran, inits }
}

test('repoRoot uses the git root of a subfolder', async () => {
  const { $, inits } = fake({}, { cwd: '/r/app/src', run: { exitCode: 0, stdout: '/r/app\n', stderr: '' } })
  expect(await repoRoot($)).toBe('/r/app')
  expect(inits[0]).toEqual({ cwd: '/r/app/src' })
})
test('repoRoot falls back to cwd outside git', async () => {
  const { $, inits } = fake({}, { cwd: '/tmp/x', run: { exitCode: 128, stdout: '', stderr: 'not a git repository' } })
  expect(await repoRoot($)).toBe('/tmp/x')
  expect(inits[0]).toEqual({ cwd: '/tmp/x' })
})

test('editJson creates a missing settings.local.json', async () => {
  const files: Record<string, string> = {}
  const { $ } = fake(files)
  const p = '/r/.claude/settings.local.json'
  expect(await editJson($, p, j => { j.enabledPlugins = { 'a@m': false } })).toBe(true)
  expect(files[p]).toBe('{\n  "enabledPlugins": {\n    "a@m": false\n  }\n}\n')
})

test('editJson keeps keys written between the backup and the write', async () => {
  const p = '/h/.claude.json'
  const files: Record<string, string> = { [p]: '{"a":1}' }
  const { $ } = fake(files, { reads: ['{"a":1}', '{"a":1,"b":2}'] })
  expect(await editJson($, p, j => { j.c = 3 }, { backup: '/h/bk' })).toBe(true)
  expect(JSON.parse(files[p] ?? '')).toEqual({ a: 1, b: 2, c: 3 })
  expect(files['/h/bk/claude.json.2026-12-03T10-00-00.000Z']).toBe('{"a":1}')
})

test('editJson writes nothing when the file does not parse', async () => {
  const p = '/h/.claude.json'
  const files: Record<string, string> = { [p]: '{bad' }
  const { $ } = fake(files)
  expect(await editJson($, p, j => { j.x = 1 })).toBe(false)
  expect(files[p]).toBe('{bad')
})

test('editJson keeps the 5 newest backups', async () => {
  const p = '/h/.claude.json'
  const files: Record<string, string> = { [p]: '{}' }
  const names = [1, 2, 3, 4, 5, 6].map(n => `claude.json.2026-12-0${n}T00-00-00.000Z`)
  const { $, ran } = fake(files, { list: [...names].reverse() })
  await editJson($, p, j => { j.x = 1 }, { backup: '/h/bk' })
  expect(ran.filter(a => a[0] === 'rm')).toEqual([['rm', `/h/bk/${names[0]}`]])
})
