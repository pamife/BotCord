import type { CompactEmoji } from 'emojibase'
import type { DiscordEmoji } from './emojiFormat'
import { hasPermission } from './messages'

export const emojiCategories = ['Smileys & emotion', 'People & body', 'Components', 'Animals & nature', 'Food & drink',
  'Travel & places', 'Activities', 'Objects', 'Symbols', 'Flags', 'Additional Unicode']

export type EmojiChoice = { key: string; label: string; aliases: string[]; category: string; emoji: DiscordEmoji; tones?: string[] }

let unicodePromise: Promise<EmojiChoice[]> | undefined
export function loadUnicodeEmojis() {
  unicodePromise ??= Promise.all([
    import('emojibase-data/en/compact.json'),
    import('emojibase-data/en/shortcodes/iamcal.json'),
    import('emojibase-data/en/shortcodes/emojibase.json'),
  ]).then(([data, primary, secondary]) => {
    const aliases = (table: Record<string, string | string[]>, hex: string) => {
      const value = table[hex]
      return Array.isArray(value) ? value : value ? [value] : []
    }
    return data.default.map((entry: CompactEmoji): EmojiChoice => ({
      key: 'u:' + entry.hexcode,
      label: entry.label,
      aliases: [...new Set([...aliases(primary.default, entry.hexcode), ...aliases(secondary.default, entry.hexcode),
        entry.label.toLowerCase().replace(/[\s-]+/g, '_'), ...(entry.tags || [])])],
      category: 'unicode:' + (entry.group ?? 10),
      emoji: { id: null, name: entry.unicode },
      tones: entry.skins?.map(skin => skin.unicode),
    }))
  })
  return unicodePromise
}

export function withSkinTone(item: EmojiChoice, tone: number): DiscordEmoji {
  return tone > 0 && item.tones?.[tone - 1] ? { ...item.emoji, name: item.tones[tone - 1] } : item.emoji
}

export function externalEmojisAllowed(guildId: string | undefined, permissions?: string) {
  return !guildId || guildId === '@me' || hasPermission(permissions, 18)
}

export function findEmojis(items: EmojiChoice[], input: string, limit = Infinity) {
  const query = input.trim().toLowerCase().replace(/^:|:$/g, '')
  if (!query) return items.slice(0, limit)
  const terms = query.replace(/[_-]/g, ' ').split(/\s+/).filter(Boolean)
  const matches = items.flatMap(item => {
    const names = [item.label, item.emoji.name || '', ...item.aliases].map(value => value.toLowerCase())
    if (names.includes(query)) return [{ item, rank: 0 }]
    if (names.some(name => name.startsWith(query))) return [{ item, rank: 1 }]
    return terms.every(term => names.some(name => name.includes(term))) ? [{ item, rank: 2 }] : []
  })
  return matches.sort((a, b) => a.rank - b.rank).slice(0, limit).map(match => match.item)
}

export function emojiQuery(value: string, cursor: number) {
  if (cursor < 1) return
  const prefix = value.slice(0, cursor)
  const match = /(?:^|[\s([{]):([a-z0-9_+-]+)$/i.exec(prefix)
  if (match) return { text: match[1], start: cursor - match[1].length - 1 }
}
