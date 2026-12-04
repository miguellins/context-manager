import type { EngineInterface } from 'claude-code'

/** The git root of the session folder, or the folder itself outside git. */
export async function repoRoot($: EngineInterface): Promise<string> {
  const cwd = await $.session.cwd()
  try {
    const r = await $.process.run(['git', 'rev-parse', '--show-toplevel'], { cwd })
    const out = r.stdout.replace(/\r?\n$/, '')
    return r.exitCode === 0 && out ? out : cwd
  } catch {
    return cwd
  }
}

/** The JSON object in a file: `{}` when missing, null when it does not parse. */
export async function readJson($: EngineInterface, path: string): Promise<Record<string, unknown> | null> {
  try {
    if (!(await $.fs.exists(path))) return {}
    const json = JSON.parse(String(await $.fs.read(path))) as unknown
    return json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Copies the file to `<dir>/<basename>.<time>` and removes all but the 5 newest copies. */
async function backUp($: EngineInterface, path: string, dir: string) {
  if (!(await $.fs.exists(path))) return
  const base = (path.split('/').pop() ?? '').replace(/^\./, '')
  const stamp = new Date(await $.clock.now()).toISOString().replace(/:/g, '-')
  await $.process.run(['mkdir', '-p', dir])
  await $.fs.write(`${dir}/${base}.${stamp}`, String(await $.fs.read(path)))
  const copies = (await $.fs.list(dir)).map(x => x.name).filter(n => n.startsWith(`${base}.`)).sort()
  for (const old of copies.slice(0, Math.max(0, copies.length - 5))) await $.process.run(['rm', `${dir}/${old}`])
}

/** Re-reads the file just before writing; returns false and writes nothing when it does not parse. */
export async function editJson(
  $: EngineInterface,
  path: string,
  change: (json: Record<string, unknown>) => void,
  opts?: { backup?: string },
): Promise<boolean> {
  if (opts?.backup) await backUp($, path, opts.backup)
  const json = await readJson($, path)
  if (!json) return false
  change(json)
  await $.process.run(['mkdir', '-p', path.split('/').slice(0, -1).join('/') || '/'])
  await $.fs.write(path, `${JSON.stringify(json, null, 2)}\n`)
  return true
}
