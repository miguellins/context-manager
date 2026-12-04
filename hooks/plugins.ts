import type { EngineInterface } from 'claude-code'
import { homeOf } from './mods'
import { editJson, readJson, repoRoot } from './repo'

/**
 * ~/.claude/plugins/installed_plugins.json maps `<name>@<marketplace>` to a list of installs (scope, installPath, projectPath).
 * The first entry's installPath holds `.claude-plugin/plugin.json`, which has the description.
 */

/** One installed plugin; `key` is `<name>@<marketplace>`, `source` the scope that decides `enabled`. */
export type PluginItem = { key: string; name: string; description: string; source: 'user' | 'project' | 'local'; enabled: boolean; installPath: string }

/** The `enabledPlugins` object of a settings file, or `{}`. */
async function enabledIn($: EngineInterface, path: string): Promise<Record<string, unknown>> {
  const json = await readJson($, path)
  const map = json?.enabledPlugins
  return map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, unknown>) : {}
}

/** The `plugins` object of installed_plugins.json, or `{}`. */
async function installedOf($: EngineInterface): Promise<Record<string, unknown>> {
  const json = await readJson($, `${homeOf($)}/.claude/plugins/installed_plugins.json`)
  const map = json?.plugins
  return map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, unknown>) : {}
}

/** The state of a plugin with no `enabledPlugins` entry: a user install is On; a project or local install is On only in its own repo. */
function unsetEnabled(first: { scope?: unknown; projectPath?: unknown } | undefined, root: string): boolean {
  return first?.scope === 'user' || first?.scope === undefined ? true : first.projectPath === root
}

/** The state of a plugin without this repo's settings.local.json: project settings, then user settings, then the install scope. */
async function inheritedEnabled($: EngineInterface, key: string): Promise<boolean> {
  const root = await repoRoot($)
  for (const path of [`${root}/.claude/settings.json`, `${homeOf($)}/.claude/settings.json`]) {
    const value = (await enabledIn($, path))[key]
    if (typeof value === 'boolean') return value
  }
  const entries = (await installedOf($))[key]
  return unsetEnabled(Array.isArray(entries) ? (entries[0] as { scope?: unknown; projectPath?: unknown } | undefined) : undefined, root)
}

/** Installed plugins; enabled and source come from the first scope with the key: local, project, user. */
export async function listPlugins($: EngineInterface): Promise<PluginItem[]> {
  const root = await repoRoot($)
  const scopes = [
    { source: 'local' as const, map: await enabledIn($, `${root}/.claude/settings.local.json`) },
    { source: 'project' as const, map: await enabledIn($, `${root}/.claude/settings.json`) },
    { source: 'user' as const, map: await enabledIn($, `${homeOf($)}/.claude/settings.json`) },
  ]
  const out: PluginItem[] = []
  for (const [key, entries] of Object.entries(await installedOf($))) {
    const hit = scopes.find(s => typeof s.map[key] === 'boolean')
    const first = Array.isArray(entries) ? (entries[0] as { installPath?: unknown; scope?: unknown; projectPath?: unknown } | undefined) : undefined
    /** No entry in any scope: a user install is On; a project or local install is On only in its own repo. */
    const unset = unsetEnabled(first, root)
    const manifest = typeof first?.installPath === 'string' ? await readJson($, `${first.installPath}/.claude-plugin/plugin.json`) : null
    out.push({
      key,
      name: key.split('@')[0] ?? key,
      description: typeof manifest?.description === 'string' ? manifest.description : '',
      source: hit?.source ?? 'user',
      enabled: hit ? hit.map[key] === true : unset,
      installPath: typeof first?.installPath === 'string' ? first.installPath : '',
    })
  }
  return out
}

/** The installed key whose name part is `modName`, or null (shown as Global only). */
export async function pluginKeyOf($: EngineInterface, modName: string): Promise<string | null> {
  return Object.keys(await installedOf($)).find(k => k.split('@')[0] === modName) ?? null
}

/** Sets `enabledPlugins[key]` in this repo's settings.local.json; the entry is deleted when it equals the inherited state. False when the file does not parse. */
export async function setRepoPlugin($: EngineInterface, key: string, enabled: boolean): Promise<boolean> {
  const path = `${await repoRoot($)}/.claude/settings.local.json`
  const inherited = await inheritedEnabled($, key)
  return editJson($, path, json => {
    const map = json.enabledPlugins && typeof json.enabledPlugins === 'object' && !Array.isArray(json.enabledPlugins) ? (json.enabledPlugins as Record<string, unknown>) : {}
    if (enabled === inherited) delete map[key]
    else map[key] = enabled
    if (Object.keys(map).length) json.enabledPlugins = map
    else delete json.enabledPlugins
  })
}

/** The state of a plugin for every folder: the user settings value, else the install-scope default. */
export async function globalEnabled($: EngineInterface, key: string): Promise<boolean> {
  const value = (await enabledIn($, `${homeOf($)}/.claude/settings.json`))[key]
  if (typeof value === 'boolean') return value
  const entries = (await installedOf($))[key]
  return unsetEnabled(Array.isArray(entries) ? (entries[0] as { scope?: unknown; projectPath?: unknown } | undefined) : undefined, await repoRoot($))
}

/** Sets `enabledPlugins[key]` in ~/.claude/settings.json, the top of the chain; false when the file does not parse. */
export async function setGlobalPlugin($: EngineInterface, key: string, enabled: boolean): Promise<boolean> {
  return editJson($, `${homeOf($)}/.claude/settings.json`, json => {
    const map = json.enabledPlugins && typeof json.enabledPlugins === 'object' && !Array.isArray(json.enabledPlugins) ? (json.enabledPlugins as Record<string, unknown>) : {}
    map[key] = enabled
    json.enabledPlugins = map
  })
}
