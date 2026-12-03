import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Components, Mentions, RichText } from './Content'
import { formatDiscordTime, prepareDiscordMarkdown } from './discordMarkdown'

afterEach(cleanup)

describe('Discord message formatting', () => {
  it('handles the screenshot’s heading, subtext, timestamp, and select preview in Components V2', () => {
    const { container } = render(<Components components={[{ type: 17, components: [
      { type: 10, content: '# 📝 TheGodGen Applications\nChoose a position.\n-# Applications system · <t:1794766299:f>' },
      { type: 1, components: [{ type: 3, placeholder: 'Select an application position...' }] },
    ] }]} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('📝 TheGodGen Applications')
    expect(container.querySelector('.discord-subtext')?.textContent).toContain('Applications system')
    expect(container.querySelector('time')?.dateTime).toBe(new Date(1794766299000).toISOString())
    expect((screen.getByRole('button', { name: 'Select an application position...' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('handles nested formatting, masked links, lists and blockquotes without exposing code as markup', () => {
    const { container } = render(<RichText content={'__under **bold**__ *italic* ~~strike~~ [Discord](https://discord.com)\n\n> quoted\n\n1. item\n   - nested\n\n' +
      '\x60<@123>\x60\n\n\x60\x60\x60js\n<:emoji:1>\n\x60\x60\x60'} />)
    expect(container.querySelector('u > strong')?.textContent).toBe('bold')
    expect(container.querySelector('em')?.textContent).toBe('italic')
    expect(container.querySelector('del')?.textContent).toBe('strike')
    expect(screen.getByRole('link', { name: 'Discord' }).getAttribute('href')).toBe('https://discord.com/')
    expect(container.querySelector('blockquote')?.textContent).toContain('quoted')
    expect(container.querySelector('ol ul')?.textContent).toContain('nested')
    expect(container.querySelector('code')?.textContent).toBe('<@123>')
    expect(container.querySelector('.discord-mention')).toBeNull()
    expect(container.querySelector('.discord-emoji')).toBeNull()
    expect(prepareDiscordMarkdown('\x60\x60multi\n<@123>\nspan\x60\x60').tokens).toEqual([])
    expect(prepareDiscordMarkdown('> \x60\x60\x60js\n> <@123>\n> \x60\x60\x60').tokens).toEqual([])
  })

  it('renders mention labels and keeps spoiler content hidden until activated', () => {
    const { container } = render(<Mentions.Provider value={{ user: { '123': 'ulv' }, role: { '456': 'Staff' }, channel: { '789': 'general' } }}>
      <RichText content={'<@!123> <@&456> <#789>\n-# Draw commitment: ||**hidden**||'} />
    </Mentions.Provider>)
    expect([...container.querySelectorAll('.discord-mention')].map(element => element.textContent)).toEqual(['@ulv', '@Staff', '#general'])
    expect(container.querySelector('.discord-spoiler > span')?.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Reveal spoiler' }))
    expect(container.querySelector('.discord-spoiler strong')?.textContent).toBe('hidden')
    expect(container.querySelector('.discord-spoiler > span')?.getAttribute('aria-hidden')).toBe('false')
  })

  it('preserves escaped mentions and renders static and animated custom emojis from Discord’s CDN', () => {
    render(<RichText content={'\\<@123> <:still:123> <a:moving:124> 😀'} />)
    expect(screen.getByText(/<@123>/).textContent).toContain('<@123>')
    expect(screen.getByRole('img', { name: ':still:' }).getAttribute('src')).toBe('https://cdn.discordapp.com/emojis/123.webp?size=48')
    expect(screen.getByRole('img', { name: ':moving:' }).getAttribute('src')).toContain('animated=true')
  })

  it('keeps script content inert and blocks unsafe link destinations', () => {
    const { container } = render(<RichText content={'<script>alert(1)</script>\n\n[x](javascript:alert%281%29) ![bad](https://example.com/image.png)'} />)
    expect(container.querySelector('script, a, img')).toBeNull()
    expect(formatDiscordTime(3600, 'R', 0, 'en')).toBe('in 1 hour')
  })
})
