import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'
import { fillNotes, noteFor, signatureOf } from './notes'

/** A hand-made `$` over in-memory files and store; `complete` is the model reply. */
function fake(files: Record<string, string>, complete: (req: { prompt: string }) => Promise<unknown>) {
  const store: Record<string, unknown> = {}
  const requests: { prompt: string }[] = []
  const $ = {
    plugin: { root: '/h/.claude/mods/context-manager' },
    fs: {
      exists: async (path: string) => path in files,
      read: async (path: string) => {
        if (!(path in files)) throw new Error(`ENOENT ${path}`)
        return files[path]
      },
    },
    store: { get: async (k: string) => store[k], set: async (k: string, v: unknown) => void (store[k] = v) },
    model: {
      complete: async (req: { prompt: string }) => {
        requests.push(req)
        return complete(req)
      },
    },
  } as unknown as EngineInterface
  return { $, store, requests }
}

const answer = async () => ({ isAnswered: true, text: 'What: Does a thing.\nWhen: Use it often.' })
const item = { id: 'mod:a', name: 'a', description: 'Does a', tools: ['t2', 't1'] }

test('signatureOf sorts the tool names', () => {
  expect(signatureOf('n', 'd', ['b', 'a'])).toBe('n|d|a,b')
})

test('the override file wins over the store', async () => {
  const f = fake({ '/h/.claude/mods/notes.json': JSON.stringify({ 'mod:a': { what: 'W', when: 'N' } }) }, answer)
  await f.$.store.set('note:mod:a', { signature: 's', what: 'x', when: 'y' })
  expect(await noteFor(f.$, 'mod:a', 's')).toEqual({ what: 'W', when: 'N' })
})

test('a changed signature returns null', async () => {
  const f = fake({}, answer)
  await f.$.store.set('note:mod:a', { signature: 's', what: 'x', when: 'y' })
  expect(await noteFor(f.$, 'mod:a', 's')).toEqual({ what: 'x', when: 'y' })
  expect(await noteFor(f.$, 'mod:a', 'other')).toBeNull()
})

test('fillNotes asks the model once for the same item', async () => {
  const f = fake({}, answer)
  expect(await fillNotes(f.$, [item])).toBe(1)
  expect(await fillNotes(f.$, [item])).toBe(0)
  expect(f.requests.length).toBe(1)
  expect(await noteFor(f.$, 'mod:a', signatureOf('a', 'Does a', ['t2', 't1']))).toEqual({ what: 'Does a thing.', when: 'Use it often.' })
})

test('a throwing model stores nothing and the next call asks again', async () => {
  let n = 0
  const f = fake({}, async () => {
    n++
    throw new Error('down')
  })
  expect(await fillNotes(f.$, [item])).toBe(0)
  expect(await fillNotes(f.$, [item])).toBe(0)
  expect(n).toBe(2)
  expect(Object.keys(f.store)).toEqual([])
})

test('an unparsable answer stores nothing', async () => {
  const f = fake({}, async () => ({ isAnswered: true, text: 'nonsense' }))
  expect(await fillNotes(f.$, [item])).toBe(0)
  expect(Object.keys(f.store)).toEqual([])
})

test('the request holds no env value', async () => {
  const f = fake({}, answer)
  await fillNotes(f.$, [{ ...item, env: { TOKEN: 'secret' } } as typeof item])
  expect(f.requests[0]?.prompt).not.toContain('secret')
  expect(f.requests[0]?.prompt).toContain('Does a')
})
