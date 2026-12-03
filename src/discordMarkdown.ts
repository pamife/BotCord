import type { Root, Parent, RootContent, Text } from 'mdast'
import type { DiscordEmoji } from './emojiFormat'

export type DiscordToken =
  | { kind: 'mention'; target: 'user' | 'role' | 'channel'; id: string }
  | { kind: 'emoji'; emoji: DiscordEmoji }
  | { kind: 'time'; seconds: number; style: string }
  | { kind: 'subtext' | 'spoiler'; content: string }

function endOfCode(text: string, index: number) {
  let end = index
  while (text[end] === '\x60') end++
  const length = end - index
  for (let cursor = end; cursor < text.length; cursor++) {
    if (text[cursor] !== '\x60') continue
    let finish = cursor
    while (text[finish] === '\x60') finish++
    if (finish - cursor === length) return finish
    cursor = finish - 1
  }
  return end
}

function endOfSpoiler(text: string, start: number) {
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '\x60') i = endOfCode(text, i) - 1
    else if (text.startsWith('||', i)) return i
  }
  return -1
}

function inlineTokens(line: string, mark: (token: DiscordToken) => string) {
  let output = ''
  for (let index = 0; index < line.length;) {
    if (line[index] === '\\' && index + 1 < line.length) {
      output += line.slice(index, index + 2)
      index += 2
      continue
    }
    if (line[index] === '\x60') {
      const end = endOfCode(line, index)
      output += line.slice(index, end)
      index = end
      continue
    }
    if (line.startsWith('](', index)) {
      let depth = 1
      let end = index + 2
      while (depth && end < line.length) {
        const ch = line[end++]
        if (ch === '\\') end++
        else if (ch === '(') depth++
        else if (ch === ')') depth--
      }
      if (!depth) {
        output += line.slice(index, end)
        index = end
        continue
      }
    }
    if (line.startsWith('||', index)) {
      const end = endOfSpoiler(line, index + 2)
      if (end > index + 2) {
        output += mark({ kind: 'spoiler', content: line.slice(index + 2, end) })
        index = end + 2
        continue
      }
    }
    if (line[index] === '<') {
      const raw = line.slice(index)
      const mention = /^<(@[!&]?|#)(\d{1,20})>/.exec(raw)
      const emoji = /^<(a?):([a-zA-Z0-9_]+):(\d{1,20})>/.exec(raw)
      const time = /^<t:(-?\d{1,13})(?::([tTdDfFsSR]))?>/.exec(raw)
      if (mention) {
        const [, type, id] = mention
        output += mark({ kind: 'mention', target: type === '#' ? 'channel' : type === '@&' ? 'role' : 'user', id })
        index += mention[0].length
        continue
      }
      if (emoji) {
        output += mark({ kind: 'emoji', emoji: { id: emoji[3], name: emoji[2], animated: emoji[1] === 'a' } })
        index += emoji[0].length
        continue
      }
      if (time && Math.abs(Number(time[1])) <= 8640000000000) {
        output += mark({ kind: 'time', seconds: Number(time[1]), style: time[2] || 'f' })
        index += time[0].length
        continue
      }
    }
    output += line[index++]
  }
  return output
}

export function prepareDiscordMarkdown(content: string, inline = false) {
  const tokens: DiscordToken[] = []
  let prefix = '\ue000'
  while (content.includes(prefix)) prefix += '\ue000'
  const marker = '\ue001'
  const mark = (token: DiscordToken) => prefix + (tokens.push(token) - 1) + marker
  let fence = ''
  let restIsQuote = false
  let inlineTicks = 0
  const sourceLines = content.replace(/\r\n?/g, '\n').split('\n')
  const lines = sourceLines.map((line, lineIndex) => {
    let source = line
    if (!fence && !inline && /^>>>[ \t]/.test(source)) {
      restIsQuote = true
      source = source.slice(4)
    }
    const lead = restIsQuote ? '> ' : ''
    const code = /^(?: {0,3}>[ \t]?)* {0,3}(\x60{3,}|~{3,})(.*)$/.exec(source)
    if (fence) {
      if (code && code[1][0] === fence[0] && code[1].length >= fence.length && !code[2].trim()) fence = ''
      return lead + source
    }
    if (!inlineTicks && code && (code[1][0] !== '\x60' || !code[2].includes('\x60'))) {
      fence = code[1]
      return lead + source
    }
    // Preserve Discord tokens inside multiline inline code spans.
    if (inlineTicks) {
      const end = [...source.matchAll(/\x60+/g)].find(run => run[0].length === inlineTicks)
      if (!end) return lead + source
      const offset = end.index! + inlineTicks
      inlineTicks = 0
      return lead + source.slice(0, offset) + inlineTokens(source.slice(offset), mark)
    }
    const subtext = !inline && /^( {0,3}(?:> )?)-#[ \t]+(.+)$/.exec(source)
    if (subtext) {
      const quote = lead + subtext[1]
      return '\n' + quote + mark({ kind: 'subtext', content: subtext[2] }) + '\n'
    }
    const ticks = [...source.matchAll(/\\.|(\x60+)/g)].flatMap(run => run[1] ? [run] : [])
    for (let i = 0; i < ticks.length; i++) {
      const length = ticks[i][1].length
      const next = ticks.findIndex((run, j) => j > i && run[1].length === length)
      if (next >= 0) {
        i = next
      } else {
        const rest = sourceLines.slice(lineIndex + 1).join('\n').split(/\n[ \t]*\n/)[0]
        if ([...rest.matchAll(/\x60+/g)].some(run => run[0].length === length)) {
          inlineTicks = length
          const offset = ticks[i].index!
          return lead + inlineTokens(source.slice(0, offset), mark) + source.slice(offset)
        }
      }
    }
    return lead + inlineTokens(source, mark)
  }).join('\n')
  const pattern = new RegExp(prefix + '(\\d+)' + marker, 'g')
  const plugin = () => (tree: Root) => {
    function visit(parent: Parent) {
      parent.children = parent.children.flatMap((node): RootContent[] => {
        if (node.type === 'strong' && lines.slice(node.position?.start.offset, node.position?.end.offset).startsWith('__')) {
          node.data = { ...node.data, hName: 'u' }
        }
        if ('children' in node) visit(node)
        if (node.type !== 'text') return [node]
        const children: RootContent[] = []
        let offset = 0
        for (const match of node.value.matchAll(pattern)) {
          const start = match.index!
          if (start > offset) children.push({ type: 'text', value: node.value.slice(offset, start) })
          const token: Text = { type: 'text', value: '', data: { hName: 'span', hProperties: { dataDiscordToken: match[1] } } }
          children.push(token)
          offset = start + match[0].length
        }
        if (!offset) return [node]
        if (offset < node.value.length) children.push({ type: 'text', value: node.value.slice(offset) })
        return children
      })
    }
    visit(tree)
  }
  return { source: lines, tokens, plugin }
}

export function formatDiscordTime(seconds: number, style: string, now = Date.now(), locale?: string) {
  const date = new Date(seconds * 1000)
  if (style === 'R') {
    const delta = (date.getTime() - now) / 1000
    const units = [['year', 31557600], ['month', 2629800], ['week', 604800], ['day', 86400],
      ['hour', 3600], ['minute', 60], ['second', 1]] as const
    const [unit, scale] = units.find(([, size]) => Math.abs(delta) >= size) || units[units.length - 1]
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(Math.round(delta / scale), unit)
  }
  const styles: Record<string, Intl.DateTimeFormatOptions> = {
    t: { timeStyle: 'short' }, T: { timeStyle: 'medium' }, d: { dateStyle: 'short' }, D: { dateStyle: 'long' },
    f: { dateStyle: 'long', timeStyle: 'short' }, F: { dateStyle: 'full', timeStyle: 'short' },
    s: { dateStyle: 'short', timeStyle: 'short' }, S: { dateStyle: 'short', timeStyle: 'medium' },
  }
  return new Intl.DateTimeFormat(locale, styles[style] || styles.f).format(date)
}
