import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { register } from './register'
import { clampLines, shortPath } from './view'
import { resetCache } from './mods'

const props = { title: 'Mods', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } as never

for (const surface of ['desktop', 'terminal'] as const) {
  test(`switches a mod off, and Show opens a side pane (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const files: Record<string, string> = {}
    const opened: string[] = []
    const find = (end: string) => Object.keys(files).find(k => k.endsWith(end))

    on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
    on('session.id', async () => ({ value: 'sid-123' }) as never)
    on('session.cwd', async () => ({ value: '/Users/test/vault' }) as never)
    on('command.register', async () => ({ value: undefined }) as never)
    const clock = mock.clock(on, { now: new Date(2026, 9, 15, 21, 0).getTime() })
    on('ui.open', async ($, e) => {
      opened.push((e as { id: string }).id)
      return { value: { isPlaced: true } } as never
    })
    on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)
    on('fs.exists', async ($, e) => ({ value: (e as { path: string }).path in files }) as never)
    on('fs.read', async ($, e) => {
      const path = (e as { path: string }).path
      if (!(path in files)) throw new Error(`ENOENT ${path}`)
      return { value: files[path] } as never
    })
    on('fs.write', async ($, e) => {
      const { path, text } = e as { path: string; text: string }
      files[path] = text
      return { value: undefined } as never
    })
    on('fs.list', async () => ({ value: [] }) as never)
    mock.env(on, { HOME: '/Users/test' })

    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    await $.command.run({ command: 'cm', args: '' } as never)
    await clock.settle()
    expect(opened, '/cm opens the pane').toContain('mods')

    const v = await $.ui.mount({ plugin: 'context-manager',surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })
    expect(await v.find({ text: 'Cache Clock' }), 'first row').toBeDefined()
    expect(await v.find({ text: 'Chat Inventory' }), 'last row').toBeDefined()
    expect(await v.find({ text: 'Global changes every folder. ~/vault changes only this folder.' }), 'footer').toBeDefined()
    expect(await v.find({ text: /^Off means off in every chat/ }), 'old help line gone').toBeUndefined()
    expect(await v.find({ text: 'New mods appear here by themselves.' }), 'old help line gone').toBeUndefined()
    expect(await v.find({ text: 'Claude Mods' }), 'header').toBeDefined()
    expect(await v.find({ text: 'Claude mods' }), 'old header gone').toBeUndefined()
    expect(await v.find({ text: 'Helper Desk' }), 'Helper Desk keeps its name').toBeDefined()
    expect(await v.find({ key: 'show-brain-dump' }), 'no Shown/Hidden on brain-dump').toBeUndefined()
    expect(await v.find({ text: '/cacheclock to show or hide' }), 'tip under Cache Clock').toBeDefined()
    expect(await v.find({ text: '/screen-share to hide private data' }), 'tip under Screen-Share').toBeDefined()

    // Cache Clock: On to Off writes the whole file with its key set to false.
    await v.press({ key: 'sw-mod-cache-clock' })
    const sw = find('/.claude/mods/switches.json') ?? ''
    expect(sw, 'switches.json written under the home folder').not.toBe('')
    expect(JSON.parse(files[sw] ?? '{}'), 'cache-clock off').toEqual({ 'cache-clock': false })

    // Helper Desk: Hide, then Show, which clears the flag and leaves the empty request file for this chat.
    await v.press({ key: 'show-helper-desk' })
    expect(JSON.parse(files[sw] ?? '{}'), 'desk hidden').toEqual({ 'cache-clock': false, 'helper-desk:hidden': true })
    expect(find('/.claude/mods/.open-helper-desk-sid-123'), 'no request on Hide').toBeUndefined()
    await v.press({ key: 'show-helper-desk' })
    expect(JSON.parse(files[sw] ?? '{}'), 'desk shown').toEqual({ 'cache-clock': false })
    const ask = find('/.claude/mods/.open-helper-desk-sid-123') ?? ''
    expect(ask, 'request file has the session id').not.toBe('')
    expect(files[ask], 'request file is empty').toBe('')

    // Off: Shown/Hidden cannot be pressed for that mod, and On brings the key back out.
    await v.press({ key: 'sw-mod-helper-desk' })
    expect(await v.find({ key: 'show-helper-desk' }), 'no Shown/Hidden button while off').toBeUndefined()
    expect(await v.find({ key: 'show-cache-clock' }), 'nor for Cache Clock, which is off').toBeUndefined()
    expect(JSON.parse(files[sw] ?? '{}'), 'both off').toEqual({ 'cache-clock': false, 'helper-desk': false })
    await v.press({ key: 'sw-mod-cache-clock' })
    expect(JSON.parse(files[sw] ?? '{}'), 'cache-clock back on: key removed').toEqual({ 'helper-desk': false })
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`Shown/Hidden on Cache Clock flips its hidden key (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const files: Record<string, string> = {}
    const find = (end: string) => Object.keys(files).find(k => k.endsWith(end))
    on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
    on('session.id', async () => ({ value: 'sid-123' }) as never)
    on('command.register', async () => ({ value: undefined }) as never)
    mock.clock(on, { now: new Date(2026, 9, 15, 21, 0).getTime() })
    on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)
    on('fs.exists', async ($, e) => ({ value: (e as { path: string }).path in files }) as never)
    on('fs.read', async ($, e) => {
      const path = (e as { path: string }).path
      if (!(path in files)) throw new Error(`ENOENT ${path}`)
      return { value: files[path] } as never
    })
    on('fs.write', async ($, e) => {
      const { path, text } = e as { path: string; text: string }
      files[path] = text
      return { value: undefined } as never
    })
    on('fs.list', async () => ({ value: [] }) as never)
    mock.env(on, {})

    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager',surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })
    await v.press({ key: 'show-cache-clock' })
    const sw = find('/.claude/mods/switches.json') ?? ''
    expect(JSON.parse(files[sw] ?? '{}'), 'hidden key set').toEqual({ 'cache-clock:hidden': true })
    expect(await v.find({ text: 'Show' }), 'the row reads Show').toBeDefined()
    expect(find('/.claude/mods/.open-cache-clock-sid-123'), 'a band mod needs no open request').toBeUndefined()

    await v.press({ key: 'show-cache-clock' })
    expect(JSON.parse(files[sw] ?? '{}'), 'hidden key removed').toEqual({})
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`Open on a pane mod writes the open request only while it is On and Shown (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const files: Record<string, string> = {}
    const find = (end: string) => Object.keys(files).find(k => k.endsWith(end))
    on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
    on('session.id', async () => ({ value: 'sid-123' }) as never)
    on('command.register', async () => ({ value: undefined }) as never)
    mock.clock(on, { now: new Date(2026, 9, 15, 21, 0).getTime() })
    on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)
    on('fs.exists', async ($, e) => ({ value: (e as { path: string }).path in files }) as never)
    on('fs.read', async ($, e) => {
      const path = (e as { path: string }).path
      if (!(path in files)) throw new Error(`ENOENT ${path}`)
      return { value: files[path] } as never
    })
    on('fs.write', async ($, e) => {
      const { path, text } = e as { path: string; text: string }
      files[path] = text
      return { value: undefined } as never
    })
    on('fs.list', async () => ({ value: [] }) as never)
    mock.env(on, {})

    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager',surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })
    for (const name of ['helper-desk', 'chat-inventory']) {
      expect(await v.find({ key: `open-${name}` }), `Open on ${name}`).toBeDefined()
    }
    expect(await v.find({ key: 'open-cache-clock' }), 'no Open on a band mod').toBeUndefined()

    await v.press({ key: 'open-helper-desk' })
    const ask = find('/.claude/mods/.open-helper-desk-sid-123') ?? ''
    expect(ask, 'open request written').not.toBe('')
    expect(files[ask], 'request file is empty').toBe('')

    // Hidden: Open cannot be pressed.
    await v.press({ key: 'show-chat-inventory' })
    expect(await v.find({ key: 'open-chat-inventory' }), 'no Open while hidden').toBeUndefined()
    // Off: Open cannot be pressed.
    await v.press({ key: 'sw-mod-helper-desk' })
    expect(await v.find({ key: 'open-helper-desk' }), 'no Open while off').toBeUndefined()
    await v.press({ key: 'show-chat-inventory' })
    expect(await v.find({ key: 'open-chat-inventory' }), 'Open again on an On and Shown mod').toBeDefined()
  })
}

// A fake machine: the files sit under any home folder, matched by the end of the path.
const disk: Record<string, string> = {
  '/.claude/mods/zeta-notes/.claude-plugin/plugin.json': JSON.stringify({ name: 'zeta-notes', description: 'Keeps short notes beside the chat' }),
  '/.claude/mods/zeta-notes/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/mods/zeta-notes/hooks/register.tsx': "const f = 'switches.json'\nawait $.command.register({ name: 'zeta', description: 'x' })",
  '/.claude/mods/plain-tool/.claude-plugin/plugin.json': JSON.stringify({ name: 'plain-tool', description: 'Does one plain thing' }),
  '/.claude/mods/plain-tool/hooks/hooks.json': JSON.stringify({ modules: ['./register.ts'] }),
  '/.claude/mods/plain-tool/hooks/register.ts': "await $.command.register({ name: 'plain' })",
  '/.claude/mods/not-a-mod/.claude-plugin/plugin.json': JSON.stringify({ name: 'not-a-mod' }),
  '/.claude/mods/not-a-mod/hooks/hooks.json': JSON.stringify({ hooks: {} }),
  '/.claude/mods/context-manager/.claude-plugin/plugin.json': JSON.stringify({ name: 'context-manager' }),
  '/.claude/mods/context-manager/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/mods/helper-desk/.claude-plugin/plugin.json': JSON.stringify({ name: 'helper-desk', description: 'long text' }),
  '/.claude/mods/helper-desk/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/mods/helper-desk/hooks/register.tsx': "readSwitch('switches.json')",
  '/opt/extra/alpha-env/.claude-plugin/plugin.json': JSON.stringify({ name: 'alpha-env', description: 'Found through the env list' }),
  '/opt/extra/alpha-env/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/opt/extra/alpha-env/hooks/register.tsx': "'switches.json'",
  '/.claude/plugins/cache/anthropic/replay-theater/0.1.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'replay-theater', description: 'Replays each edit' }),
  '/.claude/plugins/cache/anthropic/replay-theater/0.1.0/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/plugins/cache/anthropic/replay-theater/0.1.0/hooks/register.tsx': "await $.command.register({ name: 'replay' })",
  '/.claude/dev-mods/sid-123/brand-new/.claude-plugin/plugin.json': JSON.stringify({ name: 'brand-new', description: 'Made in this chat' }),
  '/.claude/dev-mods/sid-123/brand-new/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/dev-mods/sid-123/brand-new/hooks/register.tsx': "'switches.json'",
  '/.claude/plugins/cache/anthropic/sec-suite/0.1.0/.claude-plugin/plugin.json': JSON.stringify({"name": "sec-suite"}),
  '/.claude/plugins/cache/anthropic/sec-suite/0.1.0/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/plugins/cache/anthropic/sec-suite/0.1.0/hooks/register.tsx': "'switches.json'",
  '/.claude/plugins/cache/anthropic/agent-suite/0.1.0/.claude-plugin/plugin.json': JSON.stringify({"name": "agent-suite"}),
  '/.claude/plugins/cache/anthropic/agent-suite/0.1.0/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/plugins/cache/anthropic/agent-suite/0.1.0/hooks/register.tsx': "'switches.json'",
  '/.claude/plugins/cache/anthropic/mcp-suite/0.1.0/.claude-plugin/plugin.json': JSON.stringify({"name": "mcp-suite"}),
  '/.claude/plugins/cache/anthropic/mcp-suite/0.1.0/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/plugins/cache/anthropic/mcp-suite/0.1.0/hooks/register.tsx': "'switches.json'",
  '/.claude/plugins/cache/anthropic/srv-suite/0.1.0/.claude-plugin/plugin.json': JSON.stringify({"name": "srv-suite", "mcpServers": {"x": {"command": "x"}}}),
  '/.claude/plugins/cache/anthropic/srv-suite/0.1.0/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/plugins/cache/anthropic/srv-suite/0.1.0/hooks/register.tsx': "'switches.json'",
  '/.claude/plugins/cache/anthropic/mcp-suite/0.1.0/.mcp.json': '{}',
  '/.claude/plugins/cache/mikael-mods/switch-board/0.3.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'switch-board' }),
  '/.claude/plugins/cache/mikael-mods/switch-board/0.3.0/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/plugins/installed_plugins.json': JSON.stringify({
    version: 2,
    plugins: Object.fromEntries(['replay-theater', 'cache-clock'].map(n => [`${n}@anthropic`, [{ scope: 'user', installPath: `/Users/test/.claude/plugins/cache/anthropic/${n}/0.1.0` }]])),
  }),
  '/.claude/plugins/cache/anthropic/cache-clock/0.1.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'cache-clock' }),
  '/.claude/plugins/cache/anthropic/cache-clock/0.1.0/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/plugins/cache/anthropic/cache-clock/0.1.0/hooks/register.tsx': "'switches.json'",
}
const dirs: Record<string, string[]> = {
  '/.claude/mods': ['zeta-notes', 'plain-tool', 'not-a-mod', 'context-manager', 'helper-desk'],
  '/.claude/dev-mods/sid-123': ['brand-new'],
  '/.claude/plugins/cache': ['anthropic'],
  '/.claude/plugins/cache/anthropic': ['replay-theater', 'sec-suite', 'agent-suite', 'mcp-suite', 'srv-suite', 'cache-clock'],
  '/.claude/plugins/cache/anthropic/cache-clock': ['0.1.0'],
  '/.claude/plugins/cache/anthropic/sec-suite': ['0.1.0'],
  '/.claude/plugins/cache/anthropic/agent-suite': ['0.1.0'],
  '/.claude/plugins/cache/anthropic/mcp-suite': ['0.1.0'],
  '/.claude/plugins/cache/anthropic/srv-suite': ['0.1.0'],
  '/.claude/plugins/cache/anthropic/sec-suite/0.1.0/skills': ['scan'],
  '/.claude/plugins/cache/anthropic/agent-suite/0.1.0/agents': ['reviewer.md'],
  '/.claude/plugins/cache/anthropic/replay-theater': ['0.1.0'],
  '/p/a/skills': ['a', 'b', 'c', 'd', 'e'],
  '/Users/test/.claude/skills': ['ui-taste'],
}
const onDisk = (path: string) => Object.keys(disk).find(k => path.endsWith(k))

for (const surface of ['desktop', 'terminal'] as const) {
  test(`finds new mods by itself, and a mod without the switch gets a note (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const files: Record<string, string> = {}
    on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
    on('session.id', async () => ({ value: 'sid-123' }) as never)
    on('command.register', async () => ({ value: undefined }) as never)
    mock.clock(on, { now: new Date(2026, 9, 16, 9, 0).getTime() })
    on('ui.open', async () => ({ value: { isPlaced: true } }) as never)
    on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)
    on('fs.exists', async ($, e) => {
      const path = (e as { path: string }).path
      return { value: path in files || onDisk(path) !== undefined } as never
    })
    on('fs.read', async ($, e) => {
      const path = (e as { path: string }).path
      if (path in files) return { value: files[path] } as never
      const k = onDisk(path)
      if (k === undefined) throw new Error(`ENOENT ${path}`)
      return { value: disk[k] } as never
    })
    on('fs.write', async ($, e) => {
      const { path, text } = e as { path: string; text: string }
      files[path] = text
      return { value: undefined } as never
    })
    on('fs.list', async ($, e) => {
      const path = ((e as { path?: string }).path ?? '').replace(/\/+$/, '')
      const dir = Object.keys(dirs).find(k => path.endsWith(k))
      if (dir) return { value: (dirs[dir] ?? []).map(name => ({ name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false })) } as never
      const names = [...new Set(Object.keys(disk).filter(k => path.endsWith(k.slice(0, k.lastIndexOf('/')))).map(k => k.slice(k.lastIndexOf('/') + 1)))]
      if (!names.length) throw new Error(`ENOENT ${path}`)
      return { value: names.map(name => ({ name, kind: 'file', size: 10, mtimeMs: 0, isLink: false })) } as never
    })
    mock.env(on, { CLAUDE_CODE_PLUGIN_DIRS: '~/.claude/mods/context-meter:/opt/extra/alpha-env/' })

    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    await $.command.run({ command: 'cm', args: '' } as never)
    const v = await $.ui.mount({ plugin: 'context-manager',surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })

    // New mods appear, named from plugin.json, with the description and the slash command.
    expect(await v.find({ text: 'Zeta Notes' }), 'new mod in ~/.claude/mods').toBeDefined()
    expect(await v.find({ text: 'Keeps short notes beside the chat' }), 'its description').toBeDefined()
    expect(await v.find({ text: '/zeta' }), 'its slash command').toBeDefined()
    expect(await v.find({ key: 'sw-mod-zeta-notes' }), 'it reads switches.json, so it has On/Off').toBeDefined()
    expect(await v.find({ text: 'Alpha Env' }), 'mod from CLAUDE_CODE_PLUGIN_DIRS').toBeDefined()
    expect(await v.find({ text: 'Replay Theater' }), 'mod installed from a marketplace').toBeDefined()
    expect(await v.find({ text: 'Brand New' }), "this chat's own new mod").toBeDefined()
    expect(await v.find({ text: 'This chat only' }), 'labelled This chat only').toBeDefined()

    // No switch in its source: a note and no toggle.
    expect(await v.find({ text: 'Plain Tool' }), 'plain-tool is listed').toBeDefined()
    expect(await v.find({ key: 'sw-mod-plain-tool' }), 'no toggle for plain-tool').toBeUndefined()
    expect(await v.find({ text: 'Not switchable yet. Ask Claude: add the /cm switch to this mod.' }), 'the note').toBeDefined()

    // Not mods: a plain plugin, and the switchboard itself.
    expect(await v.find({ text: 'Not A Mod' }), 'no modules key, not a mod').toBeUndefined()
    expect(await v.find({ key: 'sw-mod-context-manager' }), 'the switchboard skips itself').toBeUndefined()

    // Known ones keep their rows, names and extras.
    expect(await v.find({ text: 'Helper Desk' }), 'helper-desk keeps its known name').toBeDefined()
    expect(await v.find({ text: 'long text' }), 'and its known description').toBeUndefined()
    expect(await v.find({ key: 'open-helper-desk' }), 'and its Open button').toBeDefined()
    expect(await v.find({ key: 'show-cache-clock' }), 'Cache Clock keeps Shown/Hidden').toBeDefined()
    expect(await v.find({ key: 'sw-mod-brain-dump' }), 'Brain-Dump is not installed, so it is not listed').toBeUndefined()
    expect(await v.find({ key: 'show-zeta-notes' }), 'a new mod has no Shown/Hidden').toBeUndefined()

    // Order: the old table, then new ones A to Z, then this chat's own.
    const order = (await v.findAll({ type: 'Box' })).map(b => b.key ?? '').filter(k => k.startsWith('row-')).map(k => k.slice(4))
    expect(order.slice(0, 2), 'old table first, only the installed ones').toEqual(['cache-clock', 'helper-desk'])
    expect(order, 'a known mod that is not installed is not listed').not.toContain('reflect')
    expect(order, 'a left-over cache folder that is not installed is not listed').not.toContain('switch-board')
    expect(order.slice(2), 'then A to Z, then this chat only').toEqual(['alpha-env', 'plain-tool', 'replay-theater', 'zeta-notes', 'brand-new'])

    // A found mod switches like a known one.
    await v.press({ key: 'sw-mod-zeta-notes' })
    const sw = Object.keys(files).find(k => k.endsWith('/.claude/mods/switches.json')) ?? ''
    expect(JSON.parse(files[sw] ?? '{}'), 'zeta-notes off').toEqual({ 'zeta-notes': false })
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`a plugin with a module and skills, agents or MCP servers lists under Plugins (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const names = ['sec-suite', 'agent-suite', 'mcp-suite', 'srv-suite']
    const plugins = Object.fromEntries([...names, 'replay-theater'].map(n => [`${n}@anthropic`, [{ scope: 'user', installPath: `/Users/test/.claude/plugins/cache/anthropic/${n}/0.1.0` }]]))
    repoMocks(on, { ...disk, '/.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins }) }, [], {}, true)
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    await $.command.run({ command: 'cm', args: '' } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })
    for (const n of names) {
      expect(await v.find({ key: `sw-mod-${n}` }), `${n} is not a mod row`).toBeUndefined()
      expect(await v.find({ key: `sw-plugin-${n}@anthropic` }), `${n} is a plugin row`).toBeDefined()
    }
    expect(await v.find({ text: 'Replay Theater' }), 'a module-only plugin stays a mod').toBeDefined()
  })
}

/** A hook as register() hands it to `on`: `$`, the event, and `next`. */
type ConnectHook = ($: unknown, e: unknown, next: (e?: unknown) => Promise<unknown>) => Promise<unknown>

/** The hooks register() adds, by event; the last one per event wins. */
const hooked: Record<string, ConnectHook> = {}
register(((event: string, a: unknown, b?: unknown) => {
  hooked[event] = (b ?? a) as ConnectHook
}) as never, {} as never)

/**
 * Calls the registered mcp.connect hook. The kit's `$` has no `mcp` noun and refuses
 * `$.mcp.connect` from a test hook, so the hook runs here with a stub `$`.
 */
function connectHook($: unknown, e: unknown, next: (e?: unknown) => Promise<unknown>) {
  return (hooked['mcp.connect'] as ConnectHook)($, e, next)
}

/** A stub `$` for the mcp.connect hook: repo `/Users/test/vault`, outside git, files from repoDisk. */
const stub = {
  plugin: { root: '/h/.claude/mods/context-manager' },
  session: { cwd: async () => '/Users/test/vault' },
  clock: { now: async () => 0 },
  process: { run: async () => ({ exitCode: 128, stdout: '', stderr: '' }) },
  fs: {
    exists: async (path: string) => Object.keys(repoDisk).some(k => path.endsWith(k)),
    read: async (path: string) => repoDisk[Object.keys(repoDisk).find(k => path.endsWith(k)) ?? ''] ?? '',
    write: async () => undefined,
  },
}

test('mcp.connect holds a server in this repo mcpOff and passes another', async () => {
  let passedOn = ''
  const next = async (e?: unknown) => {
    passedOn = (e as { server: string }).server
    return { value: { isConnected: true, server: passedOn } }
  }
  const held = (await connectHook(stub, { server: 'held-srv', provider: { plugin: 'p1', tier: 'user' } }, next)) as { value: { isConnected: boolean; reason?: string } }
  expect(held.value, 'held: answered without next').toMatchObject({ isConnected: false, reason: 'disabled' })
  expect(passedOn, 'next not called for held-srv').toBe('')
  const passed = (await connectHook(stub, { server: 'other-srv', provider: { plugin: 'p2', tier: 'user' } }, next)) as { value: { isConnected: boolean } }
  expect(passed.value.isConnected, 'other-srv passes').toBe(true)
  expect(passedOn, 'next called for other-srv').toBe('other-srv')
  const broken = { ...stub, session: { cwd: async () => { throw new Error('boom') } } }
  const safe = (await connectHook(broken, { server: 'held-srv', provider: { plugin: 'p1', tier: 'user' } }, next)) as { value: { isConnected: boolean } }
  expect(safe.value.isConnected, 'an error lets the server through').toBe(true)
})

/** The answer gate of `model.complete`: open answers at once; closed holds every answer until opened. */
type Gate = { open: boolean; release: () => void; wait: () => Promise<void> }

/** A gate that starts open. */
function gate(): Gate {
  let waiters: (() => void)[] = []
  const g: Gate = {
    open: true,
    release: () => {
      g.open = true
      for (const w of waiters) w()
      waiters = []
    },
    wait: () => (g.open ? Promise.resolve() : new Promise<void>(r => waiters.push(r))),
  }
  return g
}

/**
 * Registers the mocks of a repo session over repoDisk plus `extra` files; repo `/Users/test/vault`.
 * Haiku answers `What: Does <name>` and counts its calls by name; MCP tools are `tools`.
 */
function repoMocks(on: On, extra: Record<string, string> = {}, tools = ['mcp__held-srv__ping'], env: Record<string, string> = {}, scan = false) {
  const files: Record<string, string> = {}
  const store: Record<string, unknown> = {}
  const asked: Record<string, number> = {}
  const haiku = gate()
  const registered: string[] = []
  const titles: string[] = []
  const ip = '/.claude/plugins/installed_plugins.json'
  const merged = { ...repoDisk, ...extra }
  if (extra[ip]) merged[ip] = JSON.stringify({ version: 2, plugins: { ...JSON.parse(repoDisk[ip] ?? '{}').plugins, ...JSON.parse(extra[ip]).plugins } })
  const read = (path: string) => (path in files ? files[path] : merged[Object.keys(merged).find(k => path.endsWith(k)) ?? ''])
  resetCache()
  on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
  on('session.id', async () => ({ value: 'sid-123' }) as never)
  on('session.cwd', async () => ({ value: '/Users/test/vault' }) as never)
  on('command.register', async (_$, e) => {
    registered.push((e as { name: string }).name)
    return { value: undefined } as never
  })
  const clock = mock.clock(on, { now: new Date(2026, 11, 3, 9, 0).getTime() })
  on('ui.open', async (_$, e) => {
    titles.push((e as { title: string }).title)
    return { value: { isPlaced: true } } as never
  })
  on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)
  on('fs.exists', async ($, e) => ({ value: read((e as { path: string }).path) !== undefined }) as never)
  on('fs.read', async ($, e) => {
    const text = read((e as { path: string }).path)
    if (text === undefined) throw new Error('ENOENT')
    return { value: text } as never
  })
  on('fs.write', async ($, e) => {
    const { path, text } = e as { path: string; text: string }
    files[path] = text
    return { value: undefined } as never
  })
  on('fs.list', async ($, e) => {
    if (!scan) {
      const at = ((e as { path?: string }).path ?? '').replace(/\/+$/, '')
      const all = Object.keys({ ...repoDisk, ...extra })
      const names = [...new Set(all.filter(k => at.endsWith(k.slice(0, k.lastIndexOf('/'))) && k.lastIndexOf('/') > 0).map(k => k.slice(k.lastIndexOf('/') + 1)))]
      return { value: names.map(name => ({ name, kind: 'file', size: 10, mtimeMs: 0, isLink: false })) } as never
    }
    const path = ((e as { path?: string }).path ?? '').replace(/\/+$/, '')
    const dir = Object.keys(dirs).find(k => path.endsWith(k))
    if (dir) return { value: (dirs[dir] ?? []).map(name => ({ name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false })) } as never
    const names = [...new Set(Object.keys(disk).filter(k => path.endsWith(k.slice(0, k.lastIndexOf('/')))).map(k => k.slice(k.lastIndexOf('/') + 1)))]
    if (!names.length) throw new Error(`ENOENT ${path}`)
    return { value: names.map(name => ({ name, kind: 'file', size: 10, mtimeMs: 0, isLink: false })) } as never
  })
  on('tool.list', async () => ({ value: tools.map(name => ({ name, description: '', mcp: true })) }) as never)
  on('store.get', async ($, e) => ({ value: store[(e as { key: string }).key] }) as never)
  on('store.set', async ($, e) => {
    const { key, value } = e as { key: string; value: unknown }
    store[key] = value
    return { value: undefined } as never
  })
  on('model.complete', async ($, e) => {
    const name = /Name: (.+)/.exec(String((e as { prompt: unknown }).prompt))?.[1] ?? ''
    asked[name] = (asked[name] ?? 0) + 1
    await haiku.wait()
    return { value: { isAnswered: true, text: `What: Does ${name}\nWhen: When you need ${name}`, usage: {} } } as never
  })
  on('mcp.connect', async ($, e) => ({ value: { isConnected: true, server: (e as { server: string }).server } }) as never)
  mock.env(on, env)
  return { files, asked, haiku, clock, registered, titles, store }
}

/** A repo with one plain plugin, one mod plugin, and an MCP server held in this repo. */
const knownMods = ['cache-clock', 'handoff', 'screen-share', 'brain-dump', 'reflect', 'helper-desk', 'chat-inventory']
const repoDisk: Record<string, string> = {
  '/.claude/plugins/cache/anthropic/cache-clock/0.1.0/hooks/register.tsx': "'switches.json'",
  '/.claude/plugins/cache/anthropic/cache-clock/0.1.0/.claude-plugin/plugin.json': JSON.stringify({ name: 'cache-clock' }),
  '/.claude/plugins/cache/anthropic/cache-clock/0.1.0/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/.claude/plugins/installed_plugins.json': JSON.stringify({
    version: 2,
    plugins: {
      'a@m': [{ scope: 'user', installPath: '/p/a' }],
      'helper-desk@mikael-mods': [{ scope: 'user', installPath: '/p/hd' }],
      'cache-clock@mikael-mods': [{ scope: 'user', installPath: '/Users/test/.claude/plugins/cache/anthropic/cache-clock/0.1.0' }],
      ...Object.fromEntries(knownMods.filter(n => n !== 'helper-desk' && n !== 'cache-clock').map(n => [`${n}@mikael-mods`, [{ scope: 'user', installPath: `/p/${n}` }]])),
    },
  }),
  ...Object.fromEntries(
    knownMods.flatMap(n => [
      [`/p/${n}/.claude-plugin/plugin.json`, JSON.stringify({ name: n })],
      [`/p/${n}/hooks/hooks.json`, JSON.stringify({ modules: ['./register.tsx'] })],
      [`/p/${n}/hooks/register.tsx`, "'switches.json'"],
    ]),
  ),
  '/p/hd/.claude-plugin/plugin.json': JSON.stringify({ name: 'helper-desk' }),
  '/p/hd/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
  '/p/hd/hooks/register.tsx': "'switches.json'",
  '/p/a/.claude-plugin/plugin.json': JSON.stringify({ name: 'a', description: 'Does plain A' }),
  '/.claude/mods/repo-switches.json': JSON.stringify({ '/Users/test/vault': { mcpOff: ['held-srv'] } }),
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`three sections, repo switches, and the mcp.connect hold (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const { files, clock } = repoMocks(
      on,
      { '/opt/mods/zz-folder/.claude-plugin/plugin.json': JSON.stringify({ name: 'zz-folder' }), '/opt/mods/zz-folder/hooks/hooks.json': JSON.stringify({ modules: ['register.tsx'] }) },
      ['mcp__held-srv__ping', 'mcp__solo__a'],
      { CLAUDE_CODE_PLUGIN_DIRS: '/opt/mods/zz-folder' },
    )

    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)

    await $.command.run({ command: 'cm', args: '' } as never)
    await clock.settle()
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })

    for (const h of ['Claude Mods', 'Plugins', 'MCP Servers']) expect(await v.find({ text: h }), `header ${h}`).toBeDefined()
    expect(await v.find({ key: 'sw-mod-helper-desk' }), 'a mod plugin has a This repo switch').toBeDefined()
    expect((await v.findAll({ type: 'Box' })).some(b => b.key?.startsWith('badge-mod-')), 'a folder-only mod shows the Global badge').toBe(true)
    expect(await v.find({ key: 'sw-plugin-helper-desk@mikael-mods' }), 'mods stay out of Plugins').toBeUndefined()
    expect(await v.find({ key: 'sw-plugin-a@m' }), 'plugin row').toBeDefined()
    expect(await v.find({ text: 'Does a' }), 'the Haiku note of a plugin, with no What: prefix').toBeDefined()
    expect(await v.find({ text: 'Does helper-desk' }), 'the Haiku note of a mod').toBeDefined()
    expect(await v.find({ text: /^(Source|What|When):/ }), 'no Source, What or When lines').toBeUndefined()
    expect(await v.find({ text: 'Does handoff' }), 'the note replaces the hand-written what').toBeDefined()
    expect(await v.find({ text: 'Not controllable here' }), 'no Not controllable text').toBeUndefined()
    expect(await v.find({ key: 'row-mcp-solo' }), 'a tool-only server is not drawn').toBeUndefined()
    expect(await v.find({ key: 'row-mcp-held-srv' }), 'a controllable server is drawn').toBeDefined()
    expect(await v.find({ key: 'sw-mcp-solo' }), 'no switch on a tool-only server').toBeUndefined()
    expect(await v.find({ key: 'sw-mcp-held-srv' }), 'MCP row with a switch').toBeDefined()

    await v.press({ key: 'sw-plugin-a@m' })
    const local = files['/Users/test/vault/.claude/settings.local.json'] ?? '{}'
    expect(JSON.parse(local), 'repo switch written').toEqual({ enabledPlugins: { 'a@m': false } })
    expect(await v.find({ text: 'Restart the session to apply.' }), 'no restart line').toBeUndefined()

    await v.press({ key: 'sw-mcp-held-srv' })
    const sw = Object.keys(files).find(k => k.endsWith('/.claude/mods/repo-switches.json')) ?? ''
    expect(JSON.parse(files[sw] ?? '{}'), 'held-srv leaves mcpOff').toEqual({ '/Users/test/vault': { mcpOff: [] } })

    // A settings file that does not parse: nothing written, and the note says so.
    files['/Users/test/vault/.claude/settings.local.json'] = '{ broken'
    await v.press({ key: 'sw-mod-helper-desk' })
    expect(files['/Users/test/vault/.claude/settings.local.json'], 'nothing written').toBe('{ broken')
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`a mod with the global switch Off and the repo On has a dim name (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    repoMocks(on, { '/.claude/mods/switches.json': JSON.stringify({ 'helper-desk': false }) })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    expect(await v.find({ key: 'sw-mod-helper-desk' }), 'the repo switch is there').toBeDefined()
    const title = async (t: string) => (await v.findAll({ type: 'Text' })).find(x => x.text === t)
    expect((await title('Helper Desk'))?.props.dimColor, 'global Off, repo On: normal text color').toBeFalsy()
    expect((await title('Chat Inventory'))?.props.dimColor, 'both On: not dim').toBeFalsy()
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`a mod that runs from a folder shows Only in Global, even with a marketplace key set to false (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    repoMocks(
      on,
      {
        '/.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins: { 'cache-clock@mikael-mods': [{ scope: 'user', installPath: '/p/cc' }] } }),
        '/.claude/settings.json': JSON.stringify({ enabledPlugins: { 'cache-clock@mikael-mods': false } }),
        '/opt/mods/cache-clock/.claude-plugin/plugin.json': JSON.stringify({ name: 'cache-clock' }),
        '/opt/mods/cache-clock/hooks/hooks.json': JSON.stringify({ modules: ['register.tsx'] }),
      },
      undefined,
      { CLAUDE_CODE_PLUGIN_DIRS: '/opt/mods/cache-clock' },
    )
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    expect(await v.find({ key: 'sw-mod-cache-clock' }), 'no repo switch of the marketplace copy').toBeUndefined()
    expect(await v.find({ key: 'sw-plugin-cache-clock@mikael-mods' }), 'the marketplace copy is not a plugin row').toBeUndefined()
    const title = (await v.findAll({ type: 'Text' })).find(x => x.text === 'Cache Clock')
    expect(title?.props.dimColor, 'the folder mod is On: not dim').toBeFalsy()
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`a marketplace mod with enabledPlugins false shows Off in Claude Code, not On (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    repoMocks(on, {
      '/.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins: { 'cache-clock@mikael-mods': [{ scope: 'user', installPath: '/p/cc' }] } }),
      '/.claude/settings.json': JSON.stringify({ enabledPlugins: { 'cache-clock@mikael-mods': false } }),
      '/p/cc/.claude-plugin/plugin.json': JSON.stringify({ name: 'cache-clock' }),
      '/p/cc/hooks/hooks.json': JSON.stringify({ modules: ['./register.tsx'] }),
      '/p/cc/hooks/register.tsx': "'switches.json'",
    })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    const texts = (await v.findAll({ type: 'Text' })).map(x => x.text)
    expect(texts.some(t => t?.startsWith('Off in Claude Code')), 'no Off in Claude Code line').toBe(false)
    expect(await v.find({ key: 'sw-mod-cache-clock' }), 'the repo switch is on the folder tab').toBeDefined()
    await v.press({ key: 'tab-global' })
    expect(await v.find({ key: 'sw-mod-cache-clock' }), 'no On switch').toBeUndefined()
    expect(await v.find({ key: 'show-cache-clock' }), 'no Shown switch').toBeUndefined()
    expect(await v.find({ key: 'sw-mod-helper-desk' }), 'other mods keep their switch').toBeDefined()
  })
}

test('context-manager never lists itself in Plugins', { timeoutMs: 20000 }, async ($, on) => {
  repoMocks(on, {
    '/.claude/plugins/installed_plugins.json': JSON.stringify({
      version: 2,
      plugins: { 'a@m': [{ scope: 'user', installPath: '/p/a' }], 'context-manager@mikael-mods': [{ scope: 'user', installPath: '/p/sb' }] },
    }),
  })
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  expect(await v.find({ key: 'sw-plugin-a@m' }), 'other plugins stay').toBeDefined()
  expect(await v.find({ key: 'sw-plugin-context-manager@mikael-mods' })).toBeUndefined()
})

test('a second /cm while a fill is pending starts no other fill', { timeoutMs: 20000 }, async ($, on) => {
  const { asked, haiku, clock } = repoMocks(on)
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  haiku.open = false
  await $.command.run({ command: 'cm', args: '' } as never)
  await clock.settle()
  await $.command.run({ command: 'cm', args: '' } as never)
  await clock.settle()
  expect(asked['cache-clock'], 'the first item asked once while the fill waits').toBe(1)
  haiku.release()
  for (let i = 0; i < 50 && !asked['held-srv']; i++) await clock.settle()
  expect(Object.values(asked).every(n => n === 1), `one call per item: ${JSON.stringify(asked)}`).toBe(true)
  expect(asked['held-srv'], 'the fill reached the last item').toBe(1)
})

/** The shortPath cases of the folder tab. */
test('shortPath swaps home for ~ and keeps trailing parts that fit', () => {
  expect(shortPath('/Users/test/Mods', '/Users/test', 40)).toBe('~/Mods')
  expect(shortPath('/Users/test/a/b/c/app/web', '/Users/test', 10)).toBe('…/app/web')
})

for (const surface of ['desktop', 'terminal'] as const) {
  test(`the Global and folder tabs set the scope (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const { clock } = repoMocks(on, {}, undefined, { HOME: '/Users/test' })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    await $.command.run({ command: 'cm', args: '' } as never)
    await clock.settle()
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    expect(await v.find({ key: 'tab-folder' }), 'folder tab').toBeDefined()
    expect(await v.find({ key: 'tab-global' }), 'global tab').toBeDefined()
    expect(await v.find({ text: '~/vault' }), 'folder name').toBeDefined()

    /** True when the tab label is the bold one. */
    const selected = async (t: string) => (await v.findAll({ type: 'Text' })).find(x => x.text === t)?.props.bold === true
    expect(await selected('~/vault'), 'folder selected at first').toBe(true)
    await v.press({ key: 'tab-global' })
    expect(await selected('Global'), 'press selects Global').toBe(true)
    expect(await selected('~/vault'), 'folder no longer selected').toBe(false)
    await $.command.run({ command: 'cm', args: '' } as never)
    await clock.settle()
    expect(await selected('~/vault'), '/cm resets to folder').toBe(true)
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`a description of 200 characters is cut to 3 lines with … (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const long = `${'word '.repeat(40)}end.`
    repoMocks(on, { '/p/a/.claude-plugin/plugin.json': JSON.stringify({ name: 'a', description: long }) })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    expect(long.length, 'about 200 characters').toBeGreaterThanOrEqual(200)
    expect(await v.find({ text: long }), 'not whole').toBeUndefined()
    expect(await v.find({ text: /^word word .*…$/ }), 'cut mark').toBeDefined()
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`an On row has no background and a green title, an Off title has no color (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    repoMocks(on, { '/.claude/mods/switches.json': JSON.stringify({ 'helper-desk': false }) })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })
    const row = async (key: string) => (await v.findAll({ type: 'Box' })).find(b => b.key === key)
    expect((await row('row-chat-inventory'))?.props.backgroundColor, 'on mod').toBeUndefined()
    expect((await row('row-chat-inventory'))?.props.paddingX, 'row padding').toBe(1)
    const title = async (t: string) => (await v.findAll({ type: 'Text' })).find(x => x.text === t)
    expect((await title('Chat Inventory'))?.props.color, 'on title').toBe(surface === 'desktop' ? '#4ade80' : 'success')
    expect((await title('Helper Desk'))?.props.color, 'off title').toBeUndefined()
  })

  test(`the divider is one dim solid line, and no — is drawn (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    on('session.usage', async () => ({ value: usageOf(1200, 19000) }) as never)
    repoMocks(on, planA, [])
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    const lines = (await v.findAll({ type: 'Text' })).filter(x => /^─+$/.test(x.text ?? ''))
    expect(lines.length, 'dividers').toBeGreaterThan(0)
    expect(lines.every(l => l.props.color === (surface === 'desktop' ? 'rgba(255,255,255,0.12)' : 'subtle')), 'divider color').toBe(true)
    expect(JSON.stringify(await v.drawn()), 'no dash').not.toContain('—')
  })

  test(`a Global-only mod on the folder tab shows the Global badge, as wide as a switch (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    scopeMocks(on)
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    const boxes = await v.findAll({ type: 'Box' })
    expect(boxes.find(b => b.key === 'badge-mod-cache-clock')?.props.width, 'badge width').toBe(6)
    expect(boxes.find(b => b.key === 'swbox-mcp-held-srv')?.props.width, 'switch width').toBe(6)
    expect((await v.findAll({ type: 'Text' })).filter(x => x.text === 'Global').length, 'Global tab text plus badge').toBeGreaterThanOrEqual(2)
    if (surface === 'desktop') {
      /** The first node with the key, in the drawn tree. */
      const find = (node: unknown, key: string): { children?: unknown[] } | undefined => {
        const n = node as { props?: { key?: string }; children?: unknown[] }
        if (n?.props?.key === key) return n
        for (const c of n?.children ?? []) {
          const f = find(c, key)
          if (f) return f
        }
        return undefined
      }
      const badge = find(await v.drawn(), 'badge-mod-cache-clock')
      const card = JSON.stringify(badge?.children)
      expect(card, 'hover card text').toContain('Only available in Global')
      expect(card, 'hidden until hover').toContain('"display":"none"')
      expect(card, 'shown on hover').toContain('"display":"flex"')
    }
  })
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`the switch of a row has no On or Off text and is 6 cells wide (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    repoMocks(on, { '/.claude/mods/switches.json': JSON.stringify({ 'helper-desk': false }) })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })
    const texts = (await v.findAll({ type: 'Text' })).map(x => x.text)
    expect(texts.filter(t => t === 'On'), 'On only in the filter').toHaveLength(1)
    expect(texts.filter(t => t === 'Off'), 'Off only in the filter').toHaveLength(1)
    expect(await v.find({ key: 'sw-mod-helper-desk' }), 'one switch per row on the Global tab').toBeDefined()
    expect((await v.findAll({ type: 'Box' })).find(b => b.key === 'swbox-mod-helper-desk')?.props.width, 'width').toBe(6)
    if (surface === 'terminal') {
      expect(texts, 'on glyphs').toContain(' ━━● ')
      expect(texts, 'off glyphs').toContain(' ●━━ ')
    } else {
      const svgs = await v.findAll({ type: 'Svg' })
      expect(svgs.map(s => s.props.alt).sort().slice(0, 1), 'Off alt').toEqual(['Off'])
      expect(svgs.every(s => (s.props.alt === 'On') === String(s.props.source).includes('#2ECA45') && (s.props.alt === 'Off') === String(s.props.source).includes('#39393D')), 'each alt matches its track').toBe(true)
      expect(svgs.some(s => s.props.alt === 'On'), 'an On switch').toBe(true)
      expect(svgs.some(s => s.props.alt === 'Off'), 'an Off switch').toBe(true)
    }
  })
}

test('the divider of a row is as wide as the pane', { timeoutMs: 20000 }, async ($, on) => {
  repoMocks(on)
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const wide = { ...(props as object), bodyColumns: 70 } as never
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props: wide })
  const lines = (await v.findAll({ type: 'Text' })).map(x => x.text ?? '').filter(t => /^─+$/.test(t))
  expect(lines.length, 'dividers drawn').toBeGreaterThan(0)
  expect(lines.every(l => l.length === 70), 'each divider is 70 wide').toBe(true)
})

/** The mocks of a vault repo with one plugin `x@m`, an MCP server and a folder-run mod; HOME is /Users/test. */
function scopeMocks(on: On) {
  return repoMocks(
    on,
    {
      '/.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins: { 'x@m': [{ scope: 'user', installPath: '/p/x' }], 'helper-desk@mikael-mods': [{ scope: 'user', installPath: '/p/hd' }] } }),
      '/opt/mods/cache-clock/.claude-plugin/plugin.json': JSON.stringify({ name: 'cache-clock' }),
      '/opt/mods/cache-clock/hooks/hooks.json': JSON.stringify({ modules: ['register.tsx'] }),
    },
    undefined,
    { HOME: '/Users/test', CLAUDE_CODE_PLUGIN_DIRS: '/opt/mods/cache-clock' },
  )
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`a plugin switch writes the file of the tab (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const { files } = scopeMocks(on)
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    const local = '/Users/test/vault/.claude/settings.local.json'
    const user = '/Users/test/.claude/settings.json'
    await v.press({ key: 'sw-plugin-x@m' })
    expect(JSON.parse(files[local] ?? '{}'), 'folder tab writes settings.local.json').toEqual({ enabledPlugins: { 'x@m': false } })
    expect(files[user], 'and not the user file').toBeUndefined()
    await v.press({ key: 'tab-global' })
    await v.press({ key: 'sw-plugin-x@m' })
    expect(JSON.parse(files[user] ?? '{}'), 'Global tab writes the user file').toEqual({ enabledPlugins: { 'x@m': false } })
    expect(JSON.parse(files[local] ?? '{}'), 'and leaves the local file').toEqual({ enabledPlugins: { 'x@m': false } })
  })

  test(`folder tab: a folder-run mod has no switch; Global tab: an MCP row has none (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    scopeMocks(on)
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    expect(await v.find({ text: 'Only in Global' }), 'no Only in Global text').toBeUndefined()
    expect(await v.find({ key: 'badge-mod-cache-clock' }), 'folder-run mod shows the Global badge').toBeDefined()
    expect(await v.find({ key: 'sw-mod-cache-clock' }), 'no mod switch on the folder tab').toBeUndefined()
    expect(await v.find({ key: 'sw-mcp-held-srv' }), 'MCP switch on the folder tab').toBeDefined()
    expect(await v.find({ key: 'show-cache-clock' }), 'no Hide/Show on the folder tab').toBeUndefined()
    await v.press({ key: 'tab-global' })
    expect(await v.find({ key: 'sw-mcp-held-srv' }), 'no MCP switch on Global').toBeUndefined()
    expect(await v.find({ key: 'badge-mcp-held-srv' }), 'MCP row shows the Folder badge').toBeDefined()
  })

  test(`Hide/Show text, and Open on both tabs while the mod is on (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    scopeMocks(on)
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    const texts = async () => (await v.findAll({ type: 'Text' })).map(x => x.text)
    expect(await v.find({ key: 'open-helper-desk' }), 'Open on the folder tab').toBeDefined()
    await v.press({ key: 'tab-global' })
    expect(await v.find({ key: 'open-helper-desk' }), 'Open on Global').toBeDefined()
    expect(await v.find({ key: 'show-helper-desk' }), 'Hide key on Global').toBeDefined()
    expect(await texts(), 'label Hide while shown').toContain('Hide')
    await v.press({ key: 'show-helper-desk' })
    expect(await texts(), 'label Show while hidden').toContain('Show')
    await v.press({ key: 'sw-mod-helper-desk' })
    expect(await v.find({ key: 'open-helper-desk' }), 'no Open key while off').toBeUndefined()
    expect(await v.find({ key: 'show-helper-desk' }), 'no Show key while off').toBeUndefined()
    await v.press({ key: 'tab-folder' })
    expect(await v.find({ key: 'open-helper-desk' }), 'no Open key on the folder tab while off').toBeUndefined()
  })
}

test('Global tab: a settings.json that does not parse stays unchanged on a plugin press', { timeoutMs: 20000 }, async ($, on) => {
  const { files } = scopeMocks(on)
  files['/Users/test/.claude/settings.json'] = '{ broken'
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  await v.press({ key: 'tab-global' })
  await v.press({ key: 'sw-plugin-x@m' })
  expect(files['/Users/test/.claude/settings.json'], 'file unchanged').toBe('{ broken')
})

test('folder tab: a non-switchable marketplace mod still flips its repo switch', { timeoutMs: 20000 }, async ($, on) => {
  const { files } = repoMocks(on, {
    '/.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins: { 'replay-theater@anthropic': [{ scope: 'user', installPath: '/p/rt' }] } }),
    ...disk,
  }, undefined, {}, true)
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  expect(await v.find({ key: 'sw-mod-replay-theater' }), 'repo switch rendered').toBeDefined()
  await v.press({ key: 'sw-mod-replay-theater' })
  expect(JSON.parse(files['/Users/test/vault/.claude/settings.local.json'] ?? '{}'), 'repo file changed').toEqual({ enabledPlugins: { 'replay-theater@anthropic': false } })
})

for (const surface of ['desktop', 'terminal'] as const) {
  test(`a Skills section with a switch per skill, and a Skills line on a plugin row (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const { files } = repoMocks(on, {
      '/.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins: { 'a@m': [{ scope: 'user', installPath: '/p/a' }] } }),
      '/Users/test/.claude/skills/ui-taste/SKILL.md': '---\ndescription: Better UI taste\n---\n',
    }, undefined, { HOME: '/Users/test' }, true)
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    expect(await v.find({ text: 'Skills' }), 'header').toBeDefined()
    expect(await v.find({ key: 'sw-skill-ui-taste' }), 'skill switch').toBeDefined()
    expect(await v.find({ text: 'Better UI taste' }), 'skill description').toBeDefined()
    expect(await v.find({ text: 'Skills: a, b, c, +2' }), 'plugin skills line').toBeDefined()

    await v.press({ key: 'sw-skill-ui-taste' })
    expect(JSON.parse(files['/Users/test/vault/.claude/settings.local.json'] ?? '{}'), 'folder tab writes the local file').toEqual({ skillOverrides: { 'ui-taste': 'off' } })
    await v.press({ key: 'tab-global' })
    await v.press({ key: 'sw-skill-ui-taste' })
    expect(JSON.parse(files['/Users/test/.claude/settings.json'] ?? '{}'), 'Global tab writes the user file').toEqual({ skillOverrides: { 'ui-taste': 'off' } })
  })
}

test('folder tab: a settings.local.json that does not parse stays unchanged on a skill press', { timeoutMs: 20000 }, async ($, on) => {
  const { files } = repoMocks(on, { '/Users/test/.claude/skills/ui-taste/SKILL.md': 'x' }, undefined, { HOME: '/Users/test' }, true)
  files['/Users/test/vault/.claude/settings.local.json'] = '{ broken'
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  await v.press({ key: 'sw-skill-ui-taste' })
  expect(files['/Users/test/vault/.claude/settings.local.json'], 'file unchanged').toBe('{ broken')
})

for (const surface of ['desktop', 'terminal'] as const) {
  test(`a Reload button follows a press that needs one, and runs reload-plugins (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    const reloads: unknown[] = []
    on('command.run', { command: 'reload-plugins' }, async (_$, e) => {
      reloads.push(e)
      return { text: '' } as never
    })
    const { clock } = repoMocks(
      on,
      {
        '/.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins: { 'a@m': [{ scope: 'user', installPath: '/p/a' }] } }),
        '/Users/test/.claude/skills/ui-taste/SKILL.md': '---\ndescription: Better UI taste\n---\n',
      },
      undefined,
      { HOME: '/Users/test', CLAUDE_CODE_PLUGIN_DIRS: '/opt/mods/cache-clock' },
      true,
    )
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })

    expect(await v.find({ key: 'reload-sw-plugin-a@m' }), 'none before a press').toBeUndefined()
    await v.press({ key: 'sw-plugin-a@m' })
    expect(await v.find({ key: 'reload-sw-plugin-a@m' }), 'after a plugin press').toBeDefined()
    await v.press({ key: 'sw-skill-ui-taste' })
    expect(await v.find({ key: 'reload-sw-skill-ui-taste' }), 'after a skill press').toBeDefined()

    await v.press({ key: 'tab-global' })
    await v.press({ key: 'sw-mod-cache-clock' })
    expect(await v.find({ key: 'reload-sw-mod-cache-clock' }), 'a mod press on Global adds none').toBeUndefined()
    expect(await v.find({ key: 'reload-sw-plugin-a@m' }), 'the others stay').toBeDefined()

    await v.press({ key: 'reload-sw-plugin-a@m' })
    await clock.settle()
    expect(reloads, 'reload-plugins ran once').toHaveLength(1)
    expect(await v.find({ key: 'reload-sw-skill-ui-taste' }), 'the list is empty: all buttons gone').toBeUndefined()
  })
}

test('a failed reload keeps the Reload button', { timeoutMs: 20000 }, async ($, on) => {
  on('command.run', { command: 'reload-plugins' }, async () => {
    throw new Error('busy')
  })
  const { clock } = repoMocks(on, { '/.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins: { 'a@m': [{ scope: 'user', installPath: '/p/a' }] } }) }, undefined, { HOME: '/Users/test' }, true)
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  await v.press({ key: 'sw-plugin-a@m' })
  await v.press({ key: 'reload-sw-plugin-a@m' })
  await clock.settle()
  expect(await v.find({ key: 'reload-sw-plugin-a@m' }), 'button stays for a retry').toBeDefined()
})

test('an MCP press shows a dim restart hint, not Reload', { timeoutMs: 20000 }, async ($, on) => {
  repoMocks(on, {}, ['mcp__plugin_eng_gh__ping'])
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  await v.press({ key: 'sw-mcp-plugin:eng:gh' })
  expect(await v.find({ key: 'reload-sw-mcp-plugin:eng:gh' }), 'no Reload for MCP').toBeUndefined()
  const hint = (await v.findAll({ type: 'Text' })).find(x => x.text === '↻ restart')
  expect(hint?.props.dimColor, 'dim restart hint').toBe(true)
})

for (const surface of ['desktop', 'terminal'] as const) {
  test(`Global tab ignores a mod that is off only in settings.local.json (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    repoMocks(on, {
      '/.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins: { 'helper-desk@mikael-mods': [{ scope: 'user', installPath: '/p/hd' }] } }),
      '/Users/test/vault/.claude/settings.local.json': JSON.stringify({ enabledPlugins: { 'helper-desk@mikael-mods': false } }),
    })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })
    expect(await v.find({ key: 'sw-mod-helper-desk' }), 'switch').toBeDefined()
    expect(await v.find({ key: 'open-helper-desk' }), 'Open').toBeDefined()
    expect(await v.find({ key: 'show-helper-desk' }), 'Hide').toBeDefined()
  })
}

test('a failed write toasts the file name', { timeoutMs: 20000 }, async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', async (_$, e) => {
    toasts.push((e as { text: string }).text)
    return { value: undefined } as never
  })
  const { files } = scopeMocks(on)
  files['/Users/test/vault/.claude/settings.local.json'] = '{ broken'
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  await v.press({ key: 'sw-plugin-x@m' })
  expect(toasts, 'toast names the file').toEqual(['Could not write .claude/settings.local.json'])
})

test('Open and Hide are plain buttons, the Global MCP row is not On, headers have a color', { timeoutMs: 20000 }, async ($, on) => {
  repoMocks(on)
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'desktop', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'desktop', component: 'Pane', requestId: 'mods', props })
  await v.press({ key: 'tab-global' })
  const buttons = await v.findAll({ type: 'Button' })
  for (const k of ['open-helper-desk', 'show-helper-desk']) expect(buttons.find(b => b.key === k)?.props.plain, k).toBe(true)
  expect((await v.findAll({ type: 'Text' })).find(x => x.text === 'Hide')?.props.color, 'no green on Hide').toBeUndefined()
  const row = (await v.findAll({ type: 'Box' })).find(b => b.key === 'row-mcp-held-srv')
  expect(row?.props.backgroundColor, 'MCP row on Global').toBeUndefined()
  expect((await v.findAll({ type: 'Text' })).find(x => x.text === 'Plugins')?.props.color, 'header color').toBeDefined()
})

test('/cm is registered and /mods is not; the pane is titled Context Manager', { timeoutMs: 20000 }, async ($, on) => {
  const { registered: names, titles } = repoMocks(on)
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  await $.command.run({ command: 'cm', args: '' } as never)
  expect(names, 'registered').toEqual(['cm'])
  expect(titles, 'title').toEqual(['Context Manager'])
})

for (const surface of ['desktop', 'terminal'] as const) {
  test(`no keyed Box around a switch button; only tabs and the badge card carry a background (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    repoMocks(on, { '/.claude/mods/switches.json': JSON.stringify({ 'helper-desk': false }) })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })
    const boxes = await v.findAll({ type: 'Box' })
    expect(boxes.filter(b => b.key?.startsWith('sw-')), 'no keyed Box around a switch').toHaveLength(0)
    const tinted = boxes.filter(b => b.props.backgroundColor !== undefined).map(b => b.key ?? '')
    expect(tinted.every(k => k.startsWith('tab-') || k.startsWith('filter-') || k === ''), `only tabs, the filter and the badge card have a background: ${tinted}`).toBe(true)
    expect(tinted.filter(k => k === '').length, 'unkeyed backgrounds are badge cards only').toBe(boxes.filter(b => b.key?.startsWith('badge-')).length * (surface === 'desktop' ? 1 : 0))
  })

  test(`each tab is half the pane wide, one row high, with a hover (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    repoMocks(on)
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    const boxes = await v.findAll({ type: 'Box' })
    /** The whole drawn tree, searched for a keyed element. */
    const find = (node: unknown, key: string): { hover?: unknown } | undefined => {
      const n = node as { props?: { key?: string }; children?: unknown[]; hover?: unknown }
      if (n?.props?.key === key) return n
      for (const c of n?.children ?? []) {
        const f = find(c, key)
        if (f) return f
      }
      return undefined
    }
    const tree = await v.drawn()
    for (const k of ['tab-global-box', 'tab-folder-box']) {
      const b = boxes.find(x => x.key === k)
      expect(b?.props.width, `${k} width`).toBe(30)
      expect(b?.props.height, `${k} height`).toBe(1)
      expect(find(tree, k)?.hover, `${k} hover`).toBeDefined()
    }
  })
}

test('the MCP Servers header is not drawn when no server is controllable', { timeoutMs: 20000 }, async ($, on) => {
  repoMocks(on, { '/.claude/mods/repo-switches.json': '{}' }, ['mcp__solo__a'])
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  expect(await v.find({ text: 'MCP Servers' }), 'no header').toBeUndefined()
  expect(await v.find({ text: 'Plugins' }), 'other headers stay').toBeDefined()
})

/** The first element of a drawn tree whose key is `key`. */
function find(node: unknown, key: string): unknown {
  const n = node as { props?: { key?: string }; children?: unknown[] }
  if (n?.props?.key === key) return n
  for (const c of n?.children ?? []) {
    const f = find(c, key)
    if (f) return f
  }
  return undefined
}

/** The Texts under a drawn node, in order, as `{ text, bold, color, dimColor }`. */
function collect(node: unknown): { text: string; bold?: boolean; color?: string; dimColor?: boolean }[] {
  const n = node as { type?: string; props?: Record<string, unknown>; children?: unknown[] } | string | undefined
  if (!n || typeof n === 'string') return []
  const own = n.type === 'Text' ? [{ text: (n.children ?? []).filter(c => typeof c === 'string').join(''), ...(n.props as object) }] : []
  return [...own, ...(n.children ?? []).flatMap(collect)] as never
}

/** The `session.usage` answer of a breakdown with one plugin MCP server of `tokens` tokens and a fixed `fixed` tokens of system prompt. */
function usageOf(tokens: number, fixed: number) {
  return {
    startedAt: 0,
    context: {
      window: 1,
      breakdown: {
        categories: [{ name: 'System prompt', tokens: fixed, color: '', isDeferred: false, kind: 'used' }],
        mcpTools: [{ name: 'mcp__plugin_a_x__t', serverName: 'plugin:a:x', tokens, isLoaded: true }],
        agents: [],
        memoryFiles: [],
      },
    },
    rateLimits: [],
  }
}

/** The plugin `a@m`, which these cost tests switch on or off. */
const planA = { '/.claude/plugins/installed_plugins.json': JSON.stringify({ version: 2, plugins: { 'a@m': [{ scope: 'user', installPath: '/p/a' }] } }) }

for (const surface of ['desktop', 'terminal'] as const) {
  test(`a plugin row shows -1.2k in light red when on, +1.2k dim when off, and the header sums the on rows (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    on('session.usage', async () => ({ value: usageOf(1200, 19000) }) as never)
    const { files } = repoMocks(on, planA, [])
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    const texts = async (t: string) => (await v.findAll({ type: 'Text' })).filter(x => x.text === t)
    const red = surface === 'desktop' ? '#f87171' : 'error'
    const onTexts = await texts('-1.2k')
    expect(onTexts, 'the row and the Plugins header').toHaveLength(2)
    expect(onTexts.every(x => x.props.color === red), 'light red').toBe(true)
    await v.press({ key: 'sw-plugin-a@m' })
    expect(JSON.parse(files['/Users/test/vault/.claude/settings.local.json'] ?? '{}'), 'plugin off').toEqual({ enabledPlugins: { 'a@m': false } })
    const off = await texts('+1.2k')
    expect(off, 'the row shows +1.2k').toHaveLength(1)
    expect(off[0]?.props.dimColor, 'dim').toBe(true)
    expect(await texts('-1.2k'), 'the header has no on row').toHaveLength(0)
    expect(await texts('—'), 'no dash placeholder').toHaveLength(0)
  })

  test(`each tab carries its total as a dim Text; no totals line; null total draws the label alone (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    on('session.usage', async () => ({ value: usageOf(3100, 19000) }) as never)
    repoMocks(on, { ...planA, '/Users/test/vault/.claude/settings.local.json': JSON.stringify({ enabledPlugins: { 'a@m': false } }) }, [], { HOME: '/Users/test' })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    const texts = async () => await v.findAll({ type: 'Text' })
    const tabTexts = async (key: string) => collect(find(await v.drawn(), key) as never)
    for (const k of ['tab-global', 'tab-folder']) {
      const t = (await tabTexts(k)).find(x => x.text.trim() === '19.0k')
      expect(t, `${k} total`).toBeDefined()
      expect(t?.dimColor, `${k} total dim`).toBe(true)
    }
    const labelOf = async (k: string) => (await tabTexts(k)).find(x => x.text.trim() !== '')
    const accent = surface === 'desktop' ? undefined : 'suggestion'
    expect((await labelOf('tab-folder'))?.bold, 'folder selected bold').toBe(true)
    expect((await labelOf('tab-folder'))?.color, 'folder accent').toBe(accent)
    expect((await labelOf('tab-global'))?.bold, 'global not selected').toBeFalsy()
    await v.press({ key: 'tab-global' })
    expect((await labelOf('tab-global'))?.bold, 'press moves selection to Global').toBe(true)
    expect((await labelOf('tab-global'))?.color, 'global accent').toBe(accent)
    expect((await labelOf('tab-folder'))?.bold, 'folder no longer selected').toBeFalsy()
    expect((await texts()).some(x => x.text.includes('tokens')), 'no totals line').toBe(false)
    if (surface === 'desktop') {
      const boxes = await v.findAll({ type: 'Box' })
      expect(boxes.find(b => b.key === 'tab-global-box')?.props.backgroundColor, 'selected light gray').toBe('rgba(255,255,255,0.14)')
      expect(boxes.find(b => b.key === 'filter-all-box')?.props.backgroundColor, 'selected filter').toBe('rgba(255,255,255,0.14)')
      expect(boxes.find(b => b.key === 'filter-on-box')?.props.backgroundColor, 'other filter').toBeUndefined()
      expect(boxes.find(b => b.key === 'tab-folder-box')?.props.backgroundColor, 'other neutral').toBeUndefined()
    }
  })

  test(`with usage that throws, the tabs show the labels alone and the pane still draws (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    on('session.usage', async () => {
      throw new Error('no session')
    })
    repoMocks(on, planA, [], { HOME: '/Users/test' })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    const texts = await v.findAll({ type: 'Text' })
    expect(texts.some(x => x.text === 'Global'), 'global label').toBe(true)
    expect(texts.some(x => x.text === '~/vault'), 'folder label').toBe(true)
    expect(texts.some(x => x.text.includes('—')), 'no dash').toBe(false)
    expect(await v.find({ key: 'sw-plugin-a@m' }), 'rows still drawn').toBeDefined()
  })

  test(`a 24-column pane shortens the folder label to leave room for its total (${surface})`, { timeoutMs: 20000 }, async ($, on) => {
    on('session.usage', async () => ({ value: usageOf(3100, 19000) }) as never)
    repoMocks(on, planA, [], { HOME: '/Users/test' })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault/some/deep/folder', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props: { ...(props as object), bodyColumns: 24 } as never })
    const texts = await v.findAll({ type: 'Text' })
    const label = texts.find(x => x.props.bold && x.text !== 'Global')
    expect(label, 'shortened folder label').toBeDefined()
    expect(label!.text.length + 1 + 5, 'label + space + total fits half of 24 with no padding').toBeLessThanOrEqual(12)
    expect(texts.some(x => x.text === 'Global'), 'Global is never shortened').toBe(true)
  })
}

test('a stored cost that is not in the live breakdown does not lower the Global total', { timeoutMs: 20000 }, async ($, on) => {
  let live = true
  on('session.usage', async () => ({ value: live ? usageOf(1200, 19000) : { ...usageOf(0, 19000), context: { window: 1, breakdown: { ...usageOf(0, 19000).context.breakdown, mcpTools: [] } } } }) as never)
  repoMocks(on, planA, [])
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  expect(await v.find({ text: ' 19.0k' }), 'live: the plugin cost is inside the folder total').toBeDefined()
  live = false
  await v.press({ key: 'tab-global' })
  expect(await v.find({ text: ' 20.2k' }), 'stored only: fixed stays 19.0k').toBeDefined()
})

test('a mod row shows the stored cost of its plugin, and the Claude Mods subtotal sums it', { timeoutMs: 20000 }, async ($, on) => {
  on('session.usage', async () => ({ value: usageOf(0, 19000) }) as never)
  const { store } = repoMocks(on, {}, [])
  store.costs = { 'plugin:helper-desk': 800 }
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  expect((await v.findAll({ type: 'Text' })).filter(x => x.text === '-800'), 'the row and the header').toHaveLength(2)
  expect(await v.find({ text: ' 19.8k' }), 'a mod that is on globally counts in the Global total').toBeDefined()
})

test('a mod row finds its cost under mcp:<name> when no plugin cost exists', { timeoutMs: 20000 }, async ($, on) => {
  on('session.usage', async () => ({ value: usageOf(0, 19000) }) as never)
  const { store } = repoMocks(on, {}, [])
  store.costs = { 'mcp:helper-desk': 800 }
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  expect((await v.findAll({ type: 'Text' })).filter(x => x.text === '-800'), 'the row and the header').toHaveLength(2)
  expect(await v.find({ text: ' 19.8k' }), 'the total uses the same id').toBeDefined()
})

test('MCP and skill rows show their costs; a Global MCP cost is dim with no sign', { timeoutMs: 20000 }, async ($, on) => {
  on('session.usage', async () => ({ value: usageOf(0, 19000) }) as never)
  const { store } = repoMocks(on, { '/Users/test/.claude/skills/ui-taste/SKILL.md': '---\ndescription: x\n---\n' }, undefined, { HOME: '/Users/test' }, true)
  store.costs = { 'mcp:held-srv': 1500, 'skill:ui-taste': 400 }
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'desktop', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'desktop', component: 'Pane', requestId: 'mods', props })
  const text = async (t: string) => (await v.findAll({ type: 'Text' })).filter(x => x.text === t)
  expect((await text('+1.5k'))[0]?.props.dimColor, 'MCP off in this folder: +1.5k dim').toBe(true)
  expect((await text('-400'))[0]?.props.color, 'skill on: -400 red').toBe('#f87171')
  await v.press({ key: 'tab-global' })
  const g = await text('1.5k')
  expect(g, 'the row and the header').toHaveLength(2)
  expect(g.every(x => x.props.dimColor === true && x.props.color === undefined), 'Global MCP cost and header dim, no red').toBe(true)
})

test('Memory and Agents sections list read-only rows from the live breakdown, with no switches', { timeoutMs: 20000 }, async ($, on) => {
  const base = usageOf(0, 19000)
  const usage = {
    ...base,
    context: {
      window: 1,
      breakdown: {
        ...base.context.breakdown,
        agents: [
          { agentType: 'Explore', source: 'built-in', tokens: 300 },
          { agentType: 'helper:worker', source: 'plugin', tokens: 150 },
        ],
        memoryFiles: [{ path: '/Users/test/.claude/CLAUDE.md', type: 'User', tokens: 700 }],
      },
    },
  }
  on('session.usage', async () => ({ value: usage }) as never)
  repoMocks(on, {}, undefined, { HOME: '/Users/test' }, true)
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'desktop', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'desktop', component: 'Pane', requestId: 'mods', props })
  const text = async (t: string) => (await v.findAll({ type: 'Text' })).filter(x => x.text === t)
  expect(await text('Memory'), 'Memory header').toHaveLength(1)
  expect(await text('Agents'), 'Agents header').toHaveLength(1)
  expect(await text('~/.claude/CLAUDE.md'), 'path with ~').toHaveLength(1)
  expect(await text('700'), 'memory row and header, unsigned').toHaveLength(2)
  expect((await text('700')).every(x => x.props.dimColor === true && x.props.color === undefined), 'dim').toBe(true)
  expect(await text('Explore'), 'agent row').toHaveLength(1)
  expect(await text('300'), 'agent row and header, unsigned').toHaveLength(2)
  expect(await text('helper:worker'), 'plugin agents are not listed').toHaveLength(0)
  const keys = (await v.findAll({ type: 'Button' })).map(b => String(b.key))
  expect(keys.filter(k => /Explore|CLAUDE/.test(k)), 'no switch keys').toHaveLength(0)
})

/** The order of the mod and plugin rows drawn now, as their `row-` keys without the prefix. */
async function rowOrder(v: { findAll: (q: { type: string }) => Promise<{ key?: string | number | null }[]> }) {
  return (await v.findAll({ type: 'Box' })).map(b => String(b.key ?? '')).filter(k => k.startsWith('row-')).map(k => k.slice(4))
}

for (const surface of ['desktop', 'terminal'] as const) {
  test(`filter All | On | Off, on rows first, sort only on /cm, tab and filter presses (${surface})`, { timeoutMs: 30000 }, async ($, on) => {
    const { clock } = repoMocks(on, { '/.claude/mods/switches.json': JSON.stringify({ 'cache-clock': false }) }, undefined, { HOME: '/Users/test' })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    await $.command.run({ command: 'cm', args: '' } as never)
    await clock.settle()
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })

    for (const k of ['filter-all', 'filter-on', 'filter-off']) expect(await v.find({ key: k }), k).toBeDefined()
    const bold = async (t: string) => (await v.findAll({ type: 'Text' })).find(x => x.text === t)?.props.bold === true
    expect(await bold('All'), 'All is the default').toBe(true)
    expect(await bold('On'), 'On is not selected').toBe(false)

    const first = await rowOrder(v)
    expect(first.indexOf('chat-inventory'), 'an On mod comes before an Off mod').toBeLessThan(first.indexOf('cache-clock'))
    expect(first.indexOf('cache-clock'), 'the Off mod is last of the mods').toBeGreaterThan(first.indexOf('handoff'))

    await v.press({ key: 'sw-mod-chat-inventory' })
    expect(await rowOrder(v), 'a switch press moves no row').toEqual(first)

    await v.press({ key: 'filter-on' })
    expect(await bold('On'), 'On selected').toBe(true)
    let now = await rowOrder(v)
    expect(now, 'filter On hides the Off mod').not.toContain('cache-clock')
    expect(now, 'filter On hides the mod turned off before the sort').not.toContain('chat-inventory')

    await v.press({ key: 'sw-mod-helper-desk' })
    expect(await rowOrder(v), 'a row turned off stays until the next sort').toContain('helper-desk')
    await v.press({ key: 'tab-folder' })
    await v.press({ key: 'tab-global' })
    expect(await bold('On'), 'a tab press keeps the filter').toBe(true)
    expect(await rowOrder(v), 'a tab press sorts again').not.toContain('helper-desk')

    await v.press({ key: 'filter-off' })
    now = await rowOrder(v)
    expect(now.sort(), 'filter Off shows only Off mods').toEqual(['cache-clock', 'chat-inventory', 'helper-desk'].sort())
    expect(await v.find({ text: 'Memory' }), 'no empty header').toBeUndefined()

    await $.command.run({ command: 'cm', args: '' } as never)
    await clock.settle()
    expect(await bold('All'), '/cm resets the filter').toBe(true)
  })
}

test('filter Off hides sections that have no Off row', { timeoutMs: 20000 }, async ($, on) => {
  repoMocks(on, { '/.claude/mods/repo-switches.json': '{}' }, undefined, { HOME: '/Users/test' })
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  await v.press({ key: 'filter-off' })
  for (const h of ['Claude Mods', 'Plugins', 'MCP Servers', 'Skills']) expect(await v.find({ text: h }), `no header ${h}`).toBeUndefined()
  await v.press({ key: 'filter-all' })
  expect(await v.find({ text: 'Claude Mods' }), 'All shows it again').toBeDefined()
})

test('a memory row that arrives after the sort stays hidden under filter Off', { timeoutMs: 20000 }, async ($, on) => {
  const base = usageOf(0, 19000)
  let memory: { path: string; type: string; tokens: number }[] = []
  on('session.usage', async () => ({ value: { ...base, context: { window: 1, breakdown: { ...base.context.breakdown, memoryFiles: memory } } } }) as never)
  repoMocks(on, { '/.claude/mods/repo-switches.json': '{}', '/.claude/mods/switches.json': JSON.stringify({ 'cache-clock': false }) }, undefined, { HOME: '/Users/test' }, true)
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  await v.press({ key: 'tab-global' })
  await v.press({ key: 'filter-off' })
  memory = [{ path: '/Users/test/.claude/CLAUDE.md', type: 'User', tokens: 700 }]
  await v.press({ key: 'sw-mod-cache-clock' })
  expect(await v.find({ text: 'Memory' }), 'late Memory row is hidden under Off').toBeUndefined()
  await v.press({ key: 'filter-all' })
  expect(await v.find({ text: 'Memory' }), 'shown under All').toBeDefined()
})

for (const surface of ['desktop', 'terminal'] as const) {
  test(`filter Off on Global hides MCP rows, and a folder mod with global Off and repo On sorts as On (${surface})`, { timeoutMs: 30000 }, async ($, on) => {
    repoMocks(on, { '/.claude/mods/switches.json': JSON.stringify({ 'helper-desk': false }) }, undefined, { HOME: '/Users/test' })
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    await v.press({ key: 'tab-global' })
    await v.press({ key: 'filter-off' })
    expect(await v.find({ key: 'row-mcp-held-srv' }), 'the Global MCP row counts as On').toBeUndefined()
    await v.press({ key: 'tab-folder' })
    expect(await v.find({ key: 'row-helper-desk' }), 'the folder switch of helper-desk is On, so filter Off hides it').toBeUndefined()
  })

  test(`a 24 column pane puts the controls under the title and drops a total that does not fit (${surface})`, { timeoutMs: 30000 }, async ($, on) => {
    repoMocks(
      on,
      { '/opt/mods/zz-folder/.claude-plugin/plugin.json': JSON.stringify({ name: 'zz-folder' }), '/opt/mods/zz-folder/hooks/hooks.json': JSON.stringify({ modules: ['register.tsx'] }) },
      undefined,
      { HOME: '/Users/test', CLAUDE_CODE_PLUGIN_DIRS: '/opt/mods/zz-folder' },
    )
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const narrow = { ...(props as object), bodyColumns: 24 } as never
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props: narrow })
    const boxes = await v.findAll({ type: 'Box' })
    expect(boxes.find(b => b.key === 'ctl-cache-clock'), 'controls box under the title').toBeDefined()
    const row = boxes.find(b => b.key === 'row-cache-clock')
    expect(JSON.stringify(row), 'no controls inside the title row').not.toContain('ctl-cache-clock')
    expect(boxes.find(b => b.key === 'badge-mod-zz-folder')?.props.width, 'badge stays 6').toBe(6)
    expect((await v.findAll({ type: 'Text' })).find(x => x.text === 'Global'), 'Global tab label whole').toBeDefined()
  })
}

test('wide rows size the controls column to the widest control', { timeoutMs: 20000 }, async ($, on) => {
  repoMocks(on, {}, undefined, { HOME: '/Users/test' })
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  const widths = (await v.findAll({ type: 'Box' })).filter(b => b.key?.startsWith('ctl-')).map(b => b.props.width)
  expect(widths.length, 'controls boxes drawn').toBeGreaterThan(0)
  expect(widths.every(w => w === widths[0] && (w as number) < 20), 'one shared width, below the old 20').toBe(true)
})

for (const surface of ['desktop', 'terminal'] as const) {
  test(`polish: cost sits in the title row, the controls are one row, tabs and filter are full-width buttons (${surface})`, { timeoutMs: 30000 }, async ($, on) => {
    on('session.usage', async () => ({ value: usageOf(1200, 19000) }) as never)
    repoMocks(on, planA, [])
    await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface, isInteractive: true } as never)
    const v = await $.ui.mount({ plugin: 'context-manager', surface, component: 'Pane', requestId: 'mods', props })
    const boxes = await v.findAll({ type: 'Box' })
    expect(await v.find({ text: 'MCP Servers' }), 'header').toBeDefined()
    expect(await v.find({ text: 'MCP servers' }), 'old header').toBeUndefined()
    const title = boxes.find(b => b.key === 'title-plugin-a@m')
    expect(JSON.stringify(title), 'title and cost in one row').toContain('"-1.2k"')
    expect(JSON.stringify(title), 'title text').toContain('"a"')
    expect(title?.props.flexDirection, 'title row').toBe('row')
    const ctl = boxes.find(b => b.key === 'ctl-plugin-a@m')
    expect(JSON.stringify(ctl), 'no cost in the controls').not.toContain('-1.2k')
    expect(ctl?.props.flexDirection, 'controls row').toBe('row')
    expect(ctl?.props.flexWrap, 'no wrap').toBe('nowrap')
    /** The width of the tab and filter Buttons: the labels they hold. */
    const label = async (key: string) => String((await v.find({ key }))?.text ?? '')
    expect((await label('tab-global')).length, 'tab-global fills its tab').toBe(30)
    const g = await label('tab-global')
    expect(g.trim().startsWith('Global'), 'label').toBe(true)
    expect(Math.abs(g.length - g.trimStart().length - (g.length - g.trimEnd().length)), 'centered').toBeLessThanOrEqual(1)
    expect((await label('filter-on')).length, 'filter-on fills its segment').toBe(20)
    expect((await label('filter-on')).trim(), 'On').toBe('On')
    expect(boxes.find(b => b.key === 'tab-global-box')?.props.marginTop, 'tab has no top margin').toBeUndefined()
    expect(ctl?.props.alignItems, 'controls centered').toBe('center')
    expect(boxes.find(b => b.key === 'filter-box')?.props.marginTop, 'filter margin').toBe(1)
  })
}

test('polish: an off row with a known cost shows +1.2k dim in the title row', { timeoutMs: 20000 }, async ($, on) => {
  on('session.usage', async () => ({ value: usageOf(1200, 19000) }) as never)
  repoMocks(on, planA, [])
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props })
  await v.press({ key: 'sw-plugin-a@m' })
  const title = (await v.findAll({ type: 'Box' })).find(b => b.key === 'title-plugin-a@m')
  expect(JSON.stringify(title)).toContain('"+1.2k"')
})

test('polish: at 24 columns no tab or filter label exceeds its segment', { timeoutMs: 20000 }, async ($, on) => {
  repoMocks(on, {}, undefined, { HOME: '/Users/test' })
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'terminal', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'terminal', component: 'Pane', requestId: 'mods', props: { ...(props as object), bodyColumns: 24 } as never })
  const len = async (key: string) => String((await v.find({ key }))?.text ?? '').length
  expect(await len('tab-global'), 'tab-global').toBe(12)
  expect(await len('tab-folder'), 'tab-folder').toBe(12)
  for (const k of ['filter-all', 'filter-on', 'filter-off']) expect(await len(k), k).toBe(8)
})

test('desktop fixes: the controls Box keeps a gap of 2 cells from the description', { timeoutMs: 20000 }, async ($, on) => {
  on('session.usage', async () => ({ value: usageOf(1200, 19000) }) as never)
  repoMocks(on, planA, [])
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'desktop', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'desktop', component: 'Pane', requestId: 'mods', props })
  const ctl = (await v.findAll({ type: 'Box' })).find(b => b.key === 'ctl-plugin-a@m')
  expect(ctl?.props.marginLeft, 'gap before the controls').toBe(2)
})

test('clampLines leaves text of up to 3 lines alone, cuts longer text with …, and breaks a long word', () => {
  expect(clampLines('short text', 20, 3)).toBe('short text')
  expect(clampLines('aaaa bbbb cccc', 4, 3), 'exactly 3 lines').toBe('aaaa bbbb cccc')
  const cut = clampLines('aaaa bbbb cccc dddd eeee', 4, 3)
  expect(cut, 'first 3 lines, last one cut').toBe('aaaa bbbb ccc…')
  expect(clampLines('x'.repeat(25), 10, 3), 'a long word breaks at the width').toBe('x'.repeat(10) + ' ' + 'x'.repeat(10) + ' xxxxx')
  expect(clampLines('x'.repeat(40), 10, 3), 'a long word that needs more than 3 lines').toBe('x'.repeat(10) + ' ' + 'x'.repeat(10) + ' ' + 'x'.repeat(9) + '…')
})

test('desktop fixes: a long skill description is cut to 3 lines ending with …', { timeoutMs: 20000 }, async ($, on) => {
  const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ')
  repoMocks(on, { '/Users/test/.claude/skills/wordy/SKILL.md': `---\ndescription: ${long}\n---\n` }, undefined, { HOME: '/Users/test' }, true)
  dirs['/Users/test/.claude/skills'] = ['ui-taste', 'wordy']
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'desktop', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'desktop', component: 'Pane', requestId: 'mods', props })
  const d = (await v.findAll({ type: 'Text' })).find(x => x.text.startsWith('word0 '))
  expect(d, 'description drawn').toBeDefined()
  expect(d!.text.endsWith('…'), 'cut').toBe(true)
  expect(d!.text.length, '3 lines of at most 60 cells').toBeLessThanOrEqual(3 * 60 + 2)
  dirs['/Users/test/.claude/skills'] = ['ui-taste']
})

test('desktop fixes: the controls sit on the name line (the row aligns to the top) and stay centered among themselves', { timeoutMs: 20000 }, async ($, on) => {
  on('session.usage', async () => ({ value: usageOf(1200, 19000) }) as never)
  repoMocks(on, planA, [])
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'desktop', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'desktop', component: 'Pane', requestId: 'mods', props })
  const boxes = await v.findAll({ type: 'Box' })
  expect(boxes.find(b => b.key === 'row-plugin-a@m')?.props.alignItems, 'row on top').toBe('flex-start')
  expect(boxes.find(b => b.key === 'ctl-plugin-a@m')?.props.alignItems, 'controls centered').toBe('center')
})

test('desktop fixes: a skill with name: other takes its cost from skill:other; a manual skill shows 0 and the tip', { timeoutMs: 20000 }, async ($, on) => {
  on('session.usage', async () => ({ value: usageOf(0, 19000) }) as never)
  const { store } = repoMocks(
    on,
    {
      '/Users/test/.claude/skills/folder-name/SKILL.md': '---\nname: other\ndescription: x\n---\n',
      '/Users/test/.claude/skills/kaizen/SKILL.md': '---\nname: kaizen\ndescription: y\ndisable-model-invocation: true\n---\n',
    },
    undefined,
    { HOME: '/Users/test' },
    true,
  )
  store.costs = { 'skill:other': 400, 'skill:folder-name': 999 }
  dirs['/Users/test/.claude/skills'] = ['folder-name', 'kaizen']
  await $.session.start({ source: 'startup', cwd: '/Users/test/vault', surface: 'desktop', isInteractive: true } as never)
  const v = await $.ui.mount({ plugin: 'context-manager', surface: 'desktop', component: 'Pane', requestId: 'mods', props })
  const text = async (t: string) => (await v.findAll({ type: 'Text' })).filter(x => x.text === t)
  expect((await text('-400'))[0]?.props.color, 'cost from the frontmatter name').toBe('#f87171')
  expect(await text('-999'), 'folder name is not the cost id').toHaveLength(0)
  expect((await text('0'))[0]?.props.dimColor, 'manual skill: 0 dim').toBe(true)
  expect(await v.find({ text: 'Only by /kaizen. Not in context.' }), 'tip').toBeDefined()
  dirs['/Users/test/.claude/skills'] = ['ui-taste']
})
