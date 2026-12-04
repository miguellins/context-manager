import type { EngineInterface } from 'claude-code'
import { homeOf } from './mods'
import { editJson, readJson, repoRoot } from './repo'
import type { Scope } from './view'

/** One skill of ~/.claude/skills or <repo>/.claude/skills; `name` is the folder, `id` the frontmatter name that keys its cost, `manual` is true for `disable-model-invocation: true`, `enabled` is false when skillOverrides says `off`. */
export type SkillItem = { name: string; id: string; manual: boolean; description: string; enabled: boolean }

/** The entry names of a folder, or [] when it does not exist. */
async function namesIn($: EngineInterface, dir: string): Promise<string[]> {
  try {
    return (await $.fs.list(dir)).map(x => x.name)
  } catch {
    return []
  }
}

/** The `description:` of the first `---` block of a SKILL.md text, without quotes; '' when there is none. */
function descriptionOf(text: string): string {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''
  const line = /^description:[ \t]*(.*)$/m.exec(block)?.[1]?.trim() ?? ''
  return line.replace(/^(["'])(.*)\1$/, '$2')
}

/** The `name:` of the first `---` block of a SKILL.md text, without quotes; '' when there is none. */
function nameOf(text: string): string {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''
  const line = /^name:[ \t]*(.*)$/m.exec(block)?.[1]?.trim() ?? ''
  return line.replace(/^(["'])(.*)\1$/, '$2')
}

/** True when the first `---` block of a SKILL.md text has `disable-model-invocation: true`. */
function manualOf(text: string): boolean {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''
  return /^disable-model-invocation:[ \t]*["']?true["']?[ \t]*$/m.test(block)
}

/** The `skillOverrides` object of a settings file, or `{}`. */
async function overridesIn($: EngineInterface, path: string): Promise<Record<string, unknown>> {
  const map = (await readJson($, path))?.skillOverrides
  return map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, unknown>) : {}
}

/** The settings file that a scope writes: the user file on Global, this repo's settings.local.json on the folder tab. */
async function fileOf($: EngineInterface, scope: Scope): Promise<string> {
  return scope === 'global' ? `${homeOf($)}/.claude/settings.json` : `${await repoRoot($)}/.claude/settings.local.json`
}

/** Global: the skills of ~/.claude/skills. Folder: those and <repo>/.claude/skills merged by name; its own file overrides the user file. */
export async function listSkills($: EngineInterface, scope: Scope): Promise<SkillItem[]> {
  const root = await repoRoot($)
  const global = await overridesIn($, `${homeOf($)}/.claude/settings.json`)
  const local = scope === 'folder' ? await overridesIn($, `${root}/.claude/settings.local.json`) : {}
  const found = new Map<string, { description: string; id: string; manual: boolean }>()
  for (const dir of scope === 'global' ? [`${homeOf($)}/.claude/skills`] : [`${homeOf($)}/.claude/skills`, `${root}/.claude/skills`]) {
    for (const name of await namesIn($, dir)) {
      const path = `${dir}/${name}/SKILL.md`
      if (!(await $.fs.exists(path))) continue
      if (found.has(name)) continue
      const text = String(await $.fs.read(path))
      found.set(name, { description: descriptionOf(text), id: nameOf(text) || name, manual: manualOf(text) })
    }
  }
  return [...found].map(([name, info]) => ({ name, ...info, enabled: (name in local ? local[name] : global[name]) !== 'off' }))
}

/** Writes `'off'` when disabled. When enabled: deletes the key, but on the folder tab writes `'on'` while the user file says `off`. An empty map is dropped. False when the file does not parse. */
export async function setSkill($: EngineInterface, scope: Scope, name: string, enabled: boolean): Promise<boolean> {
  const inheritedOff = scope === 'folder' && (await overridesIn($, `${homeOf($)}/.claude/settings.json`))[name] === 'off'
  return editJson($, await fileOf($, scope), json => {
    const map = json.skillOverrides && typeof json.skillOverrides === 'object' && !Array.isArray(json.skillOverrides) ? (json.skillOverrides as Record<string, unknown>) : {}
    if (enabled && !inheritedOff) delete map[name]
    else map[name] = enabled ? 'on' : 'off'
    if (Object.keys(map).length) json.skillOverrides = map
    else delete json.skillOverrides
  })
}

/** The folder names under `<installPath>/skills`; [] for an empty path or a plugin with no skills. Plain files are not skills. */
export async function pluginSkills($: EngineInterface, installPath: string): Promise<string[]> {
  if (!installPath) return []
  try {
    return (await $.fs.list(`${installPath}/skills`)).filter(x => x.kind === 'dir').map(x => x.name)
  } catch {
    return []
  }
}
