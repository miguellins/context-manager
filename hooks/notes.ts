import type { EngineInterface } from 'claude-code'
import { homeOf } from './mods'
import { readJson } from './repo'

/** The two lines shown under a row: what the item does and when to use it. */
export type Note = { what: string; when: string }

/** The text that says whether a stored note is still current. */
export function signatureOf(name: string, description: string, tools: string[]): string {
  return `${name}|${description}|${[...tools].sort().join(',')}`
}

/** A note from the override object or the store entry: both lines must be text. */
function asNote(v: unknown): Note | null {
  const n = v as Partial<Note> | null | undefined
  return n && typeof n.what === 'string' && typeof n.when === 'string' && n.what && n.when ? { what: n.what, when: n.when } : null
}

/** The user's override first, then the stored note when its signature matches; else null. */
export async function noteFor($: EngineInterface, id: string, signature: string): Promise<Note | null> {
  const file = await readJson($, `${homeOf($)}/.claude/mods/notes.json`)
  const own = asNote(file?.[id])
  if (own) return own
  const stored = (await $.store.get(`note:${id}`)) as { signature?: string } | undefined
  return stored?.signature === signature ? asNote(stored) : null
}

/** The Haiku request: name, description and tool names only. */
function promptFor(i: { name: string; description: string; tools: string[] }): string {
  return [
    'Describe this Claude Code add-on for a settings list.',
    'Answer with exactly two lines, each under 80 characters, plain words, no other text:',
    'What: <what it does>',
    'When: <when to use it>',
    '',
    `Name: ${i.name}`,
    `Description: ${i.description}`,
    `Tools: ${i.tools.join(', ') || 'none'}`,
  ].join('\n')
}

/** Reads the `What:` and `When:` lines of an answer; null when either is missing. */
function parseNote(text: string): Note | null {
  const what = /^\s*What:\s*(.+)$/im.exec(text)?.[1]?.trim()
  const when = /^\s*When:\s*(.+)$/im.exec(text)?.[1]?.trim()
  return what && when ? { what, when } : null
}

/** Writes a note for each item that has none, one at a time; returns how many were written. */
export async function fillNotes(
  $: EngineInterface,
  items: { id: string; name: string; description: string; tools: string[] }[],
): Promise<number> {
  let written = 0
  for (const i of items) {
    const signature = signatureOf(i.name, i.description, i.tools)
    try {
      if (await noteFor($, i.id, signature)) continue
      const r = await $.model.complete({ model: 'haiku', effort: 'low', prompt: promptFor(i), timeoutMs: 20_000 })
      const note = r.isAnswered ? parseNote(r.text) : null
      if (!note) continue
      await $.store.set(`note:${i.id}`, { signature, ...note })
      written++
    } catch {
      /** A failed answer stores nothing; the next call asks again. */
    }
  }
  return written
}
