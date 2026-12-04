import type { EngineInterface } from 'claude-code'
import { formatTokens } from './costs'

/** The components of the current surface, as `$.ui.resolve(e)` returns them. */
export type Ui = ReturnType<EngineInterface['ui']['resolve']>

/** The scope of the pane: every chat, or the folder of this chat. */
export type Scope = 'global' | 'folder'

/** Swaps the home prefix for `~`; a path longer than `max` keeps the trailing parts that fit after `…/`. */
export function shortPath(path: string, home: string, max: number): string {
  const full = home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path
  if (full.length <= max) return full
  const parts = full.split('/')
  let tail = ''
  for (let i = parts.length - 1; i >= 0; i--) {
    const next = tail ? `${parts[i]}/${tail}` : (parts[i] as string)
    if (`…/${next}`.length > max) break
    tail = next
  }
  return tail ? `…/${tail}` : `…/${parts[parts.length - 1]}`
}

/** Word-wraps `text` at `width` cells (a longer word breaks at `width`). Text of more than `lines` lines becomes its first `lines` lines joined with spaces, the last one cut to `width - 1` cells plus `…`. */
export function clampLines(text: string, width: number, lines: number): string {
  /** The wrapped lines of the text. */
  const wrapped: string[] = []
  /** The line being filled. */
  let line = ''
  for (let word of text.split(/\s+/).filter(Boolean)) {
    while (word.length > width) {
      if (line) wrapped.push(line)
      wrapped.push(word.slice(0, width))
      line = ''
      word = word.slice(width)
    }
    if (line && line.length + 1 + word.length > width) {
      wrapped.push(line)
      line = ''
    }
    line = line ? `${line} ${word}` : word
  }
  if (line) wrapped.push(line)
  if (wrapped.length <= lines) return wrapped.join(' ')
  return [...wrapped.slice(0, lines - 1), `${(wrapped[lines - 1] as string).slice(0, width - 1)}…`].join(' ')
}

/** The two scope tabs: the label and its dim total in each; the selected one is a light gray Box on Desktop and bold underlined on the terminal. */
export function Tabs(props: { scope: Scope; folder: string; global: number | null; folderTotal: number | null; width: number; desktop: boolean; ui: Ui }) {
  const { Box, Text, Button } = props.ui
  /** The handler of every button: presses go to `ui.press`. */
  const noop = () => undefined
  /** The width of one tab. */
  const half = Math.floor(props.width / 2)
  /** The side padding of a tab: none when the pane is too narrow for `Global` and its total. */
  const pad = half >= 16 ? 1 : 0
  /** One tab: its key, label, total (`null` draws the label alone) and whether it is the selected one; a label too long for the room left is shortened. */
  const tab = (key: string, label: string, total: number | null, on: boolean) => {
    const wide = total === null ? '' : ` ${formatTokens(total)}`
    /** The total goes first when it does not fit whole next to a label of at least 4 cells. */
    const sum = half - 2 * pad - wide.length >= (key === 'tab-folder' ? 4 : label.length) ? wide : ''
    const room = Math.max(1, half - 2 * pad - sum.length)
    const fit = key === 'tab-folder' && label.length > room ? shortPath(label, '', room) : label
    const shown = key === 'tab-folder' && fit.length > room ? `${fit.slice(0, Math.max(0, room - 1))}…` : fit
    const text = on ? <Text bold underline={!props.desktop} color={props.desktop ? undefined : 'suggestion'}>{shown}</Text> : <Text dimColor>{shown}</Text>
    /** The blank cells that center the label and total in the whole tab; the right side takes the odd cell. */
    const left = Math.floor((half - shown.length - sum.length) / 2)
    const right = Math.max(0, half - shown.length - sum.length - left)
    return (
      <Box
        key={`${key}-box`}
        backgroundColor={on && props.desktop ? 'rgba(255,255,255,0.14)' : undefined}
        width={half}
        height={1}
        hover={{ backgroundColor: props.desktop ? 'rgba(255,255,255,0.08)' : 'userMessageBackground' }}
      >
        <Button key={key} plain onPress={noop}>
          <Text>{' '.repeat(Math.max(0, left))}</Text>
          {text}
          {sum ? <Text dimColor>{sum}</Text> : null}
          <Text>{' '.repeat(right)}</Text>
        </Button>
      </Box>
    )
  }
  return (
    <Box flexDirection="row">
      {tab('tab-global', 'Global', props.global, props.scope === 'global')}
      {tab('tab-folder', props.folder, props.folderTotal, props.scope === 'folder')}
    </Box>
  )
}

/** The filter under the tabs: `All | On | Off`, a third of the width each, styled like the tabs; presses are `filter-all`, `filter-on` and `filter-off`. */
export function Filter(props: { value: 'all' | 'on' | 'off'; width: number; desktop: boolean; ui: Ui }) {
  const { Box, Text, Button } = props.ui
  /** The handler of every button: presses go to `ui.press`. */
  const noop = () => undefined
  /** The width of one segment. */
  const third = Math.floor(props.width / 3)
  return (
    <Box key="filter-box" flexDirection="row" marginTop={1}>
      {(['all', 'on', 'off'] as const).map(v => {
        const on = props.value === v
        const label = v === 'all' ? 'All' : v === 'on' ? 'On' : 'Off'
        return (
          <Box
            key={`filter-${v}-box`}
            backgroundColor={on && props.desktop ? 'rgba(255,255,255,0.14)' : undefined}
            width={third}
            height={1}
            hover={{ backgroundColor: props.desktop ? 'rgba(255,255,255,0.08)' : 'userMessageBackground' }}
          >
            <Button key={`filter-${v}`} plain onPress={noop}>
              <Text>{' '.repeat(Math.max(0, Math.floor((third - label.length) / 2)))}</Text>
              {on ? <Text bold underline={!props.desktop} color={props.desktop ? undefined : 'suggestion'}>{label}</Text> : <Text dimColor>{label}</Text>}
              <Text>{' '.repeat(Math.max(0, third - label.length - Math.floor((third - label.length) / 2)))}</Text>
            </Button>
          </Box>
        )
      })}
    </Box>
  )
}

/** The iOS-style switch drawn on Desktop: 42x26 track (#2ECA45 On, #39393D Off), white 22 thumb with a 2 margin. */
const switchSvg = (on: boolean) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 42 26"><rect width="42" height="26" rx="13" fill="${on ? '#2ECA45' : '#39393D'}"/><circle cx="${on ? 29 : 13}" cy="13" r="11" fill="#fff"/></svg>`

/** The switch of a row, 6 cells wide: on Desktop a vector iOS switch under a blank plain Button (a Button cannot hold an Svg), on the terminal ` ━━● ` / ` ●━━ `. */
export function Switch(props: { id: string; on: boolean; desktop: boolean; ui: Ui }) {
  const { Box, Text, Button } = props.ui
  /** The vector element, which only the Desktop surface has. */
  const Svg = 'Svg' in props.ui ? props.ui.Svg : undefined
  /** The handler of every button: presses go to `ui.press`. */
  const noop = () => undefined
  return (
    <Box key={`swbox-${props.id.replace(/^sw-/, '')}`} width={6} alignItems="center" justifyContent="center" flexShrink={0}>
      {props.desktop && Svg ? (
        <>
          <Svg source={switchSvg(props.on)} alt={props.on ? 'On' : 'Off'} width={26} height={16} />
          <Box position="absolute" top={0} left={0}>
            <Button key={props.id} label={props.on ? 'On' : 'Off'} plain onPress={noop}>
              <Text>{'      '}</Text>
            </Button>
          </Box>
        </>
      ) : (
        <Button key={props.id} label={props.on ? 'On' : 'Off'} plain onPress={noop}>
          {props.on ? <Text color="success">{' ━━● '}</Text> : <Text dimColor>{' ●━━ '}</Text>}
        </Button>
      )}
    </Box>
  )
}

/** A 6-cell dim badge that stands where the switch would be; on Desktop a hover card shows `tip`. */
export function Badge(props: { id: string; label: string; tip: string; desktop: boolean; ui: Ui }) {
  const { Box, Text } = props.ui
  return (
    <Box key={`badge-${props.id}`} width={6} flexShrink={0}>
      <Text dimColor>{props.label}</Text>
      {props.desktop ? (
        <Box position="absolute" right={0} top={1} display="none" hover={{ display: 'flex' }} backgroundColor="rgba(30,30,30,0.95)" paddingX={1}>
          <Text wrap="truncate-end">{props.tip}</Text>
        </Box>
      ) : null}
    </Box>
  )
}

/** The color of a cost that is counted now (starts with `-`): light red on Desktop, the `error` theme key on the terminal. */
const costColor = (desktop: boolean) => (desktop ? '#f87171' : 'error')

/** One row: title, whole description, tip and extra line on the left, the cost and controls on the right, a divider under it. */
export function Item(props: { id: string; title: string; on: boolean; cost: string; description: string; tip?: string; extra?: string; controls: JSX.Element; controlsWidth?: number; width: number; desktop: boolean; ui: Ui }) {
  const { Box, Text } = props.ui
  const counted = props.cost.startsWith('-')
  /** True below 40 cells: the controls move to a line under the title. */
  const narrow = props.width < 40
  /** The cells a description has: the pane minus padding, the gaps and the controls column; at least 10. */
  const textWidth = narrow ? props.width - 2 : Math.max(10, props.width - (props.controlsWidth ?? 20) - 2 - 1 - 2)
  return (
    <Box key={`item-${props.id}`} flexDirection="column" marginTop={1}>
      <Box key={`row-${props.id}`} flexDirection="row" justifyContent="space-between" alignItems="flex-start" gap={1} paddingX={1}>
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <Box key={`title-${props.id}`} flexDirection="row" gap={1}>
            <Box flexShrink={1}>
              <Text bold color={props.on ? (props.desktop ? '#4ade80' : 'success') : undefined} wrap="wrap">
                {props.title}
              </Text>
            </Box>
            {props.cost ? (
              <Box flexShrink={0}>
                <Text color={counted ? costColor(props.desktop) : undefined} dimColor={!counted}>
                  {props.cost}
                </Text>
              </Box>
            ) : null}
          </Box>
          {props.description ? (
            <Text dimColor wrap="wrap">
              {clampLines(props.description, textWidth, 3)}
            </Text>
          ) : null}
          {props.tip ? (
            <Text dimColor italic wrap="wrap">
              {props.tip}
            </Text>
          ) : null}
          {props.extra ? (
            <Text dimColor italic wrap="wrap">
              {props.extra}
            </Text>
          ) : null}
        </Box>
        {narrow ? null : (
          <Box key={`ctl-${props.id}`} flexDirection="row" flexWrap="nowrap" alignItems="center" marginLeft={2} width={props.controlsWidth ?? 20} flexShrink={0} justifyContent="flex-end">
            {props.controls}
          </Box>
        )}
      </Box>
      {narrow ? (
        <Box key={`ctl-${props.id}`} flexDirection="row" flexWrap="nowrap" alignItems="center" paddingX={1} justifyContent="flex-end">
          {props.controls}
        </Box>
      ) : null}
      <Text color={props.desktop ? 'rgba(255,255,255,0.12)' : 'subtle'} wrap="truncate-end">
        {'─'.repeat(props.width)}
      </Text>
    </Box>
  )
}

/** A section header: bold and colored (blue on Desktop, the `suggestion` theme key on the terminal), with two blank lines above and the subtotal at the right. */
export function Header(props: { label: string; subtotal: string; desktop: boolean; ui: Ui }) {
  const { Box, Text } = props.ui
  const counted = props.subtotal.startsWith('-')
  return (
    <Box key={`head-${props.label}`} marginTop={2} flexDirection="row" justifyContent="space-between">
      <Text bold color={props.desktop ? '#60a5fa' : 'suggestion'}>
        {props.label}
      </Text>
      <Text color={counted ? costColor(props.desktop) : undefined} dimColor={!counted}>
        {props.subtotal}
      </Text>
    </Box>
  )
}
