import { describe, expect, it } from 'vitest'
import { emojiQuery, externalEmojisAllowed, findEmojis, loadUnicodeEmojis, withSkinTone } from './emojiCatalog'
import { emojiMarkup, emojiUrl, reactionEmoji } from './emojiFormat'
import { emojiRevisionKey } from './useEmojiCatalog'

describe('Discord emoji catalog', () => {
  it('loads grouped Unicode entries, aliases, and skin-tone variants', async () => {
    const items = await loadUnicodeEmojis()
    expect(items.length).toBeGreaterThan(1800)
    expect(new Set(items.map(item => item.category)).size).toBe(11)
    const [thumb] = findEmojis(items, 'thumbsup', 1)
    expect(emojiMarkup(withSkinTone(thumb, 0))).toBe('👍')
    expect(emojiMarkup(withSkinTone(thumb, 3))).toBe('👍🏽')
    expect(findEmojis(items, 'waving hand', 1)[0].emoji.name).toBe('👋')
  })

  it('uses Discord custom emoji and reaction syntax, with animated CDN previews', () => {
    const still = { id: '123456789012345678', name: 'still' }
    const moving = { ...still, name: 'moving', animated: true }
    expect(emojiMarkup(still)).toBe('<:still:123456789012345678>')
    expect(emojiMarkup(moving)).toBe('<a:moving:123456789012345678>')
    expect(reactionEmoji(moving)).toBe('moving:123456789012345678')
    expect(emojiUrl(moving.id, moving.animated)).toContain('animated=true')
    expect(emojiUrl('../evil', true)).toBeUndefined()
  })

  it('limits cross-guild emoji and identifies composer shortcodes at the caret', () => {
    expect(externalEmojisAllowed('guild', '0')).toBe(false)
    expect(externalEmojisAllowed('guild', String(1n << 18n))).toBe(true)
    expect(externalEmojisAllowed('guild', '8')).toBe(true)
    expect(externalEmojisAllowed('@me', '0')).toBe(true)
    expect(emojiQuery('Hello :thu world', 10)).toEqual({ text: 'thu', start: 6 })
    expect(emojiQuery('<a:moving', 9)).toBeUndefined()
  })

  it('refreshes only the appropriate account and guild on emoji or eligibility events', () => {
    const signal = { accountId: 'bot', name: 'GUILD_EMOJIS_UPDATE', data: { guild_id: 'g' }, time: 0 }
    expect(emojiRevisionKey(signal)).toBe('bot:g')
    expect(emojiRevisionKey({ ...signal, name: 'READY', data: null })).toBe('bot:*')
    expect(emojiRevisionKey({ ...signal, name: 'GUILD_MEMBER_UPDATE', data: { guild_id: 'g', user: { id: 'other' } } })).toBeUndefined()
    expect(emojiRevisionKey({ ...signal, name: 'GUILD_MEMBER_UPDATE', data: { guild_id: 'g', user: { id: 'bot' } } })).toBe('bot:g')
  })
})
