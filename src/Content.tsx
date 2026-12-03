import { createContext, lazy, Suspense, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Bot, ChevronDown, Download, ExternalLink, File, ImageOff } from 'lucide-react'
import Markdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { api, desktop } from './api'
import { formatDiscordTime, prepareDiscordMarkdown, type DiscordToken } from './discordMarkdown'
import { emojiUrl, type DiscordEmoji } from './emojiFormat'
import { discordMedia, displayName } from './types'
import type { Attachment, Component, Embed, User } from './types'

const CodeBlock = lazy(() => import('./CodeBlock'))

const tones = ['violet', 'mint', 'amber', 'blue', 'pink']
export function Avatar({ user, small, guildId, guildAvatar }: { user: User; small?: boolean; guildId?: string; guildAvatar?: string | null }) {
  const name = displayName(user)
  const tone = tones[Number(user.id.slice(-3)) % tones.length] || 'violet'
  const animation = (hash: string) => hash.startsWith('a_') ? '&animated=true' : ''
  const url = guildId && guildAvatar
    ? discordMedia(`https://cdn.discordapp.com/guilds/${guildId}/users/${user.id}/avatars/${guildAvatar}.webp?size=64${animation(guildAvatar)}`)
    : user.avatar && discordMedia(`https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.webp?size=64${animation(user.avatar)}`)
  return <span className={`avatar ${user.bot ? 'avatar-bot' : tone} ${small ? 'avatar-small' : ''}`} aria-hidden="true">
    {url ? <img src={url} alt="" /> : user.bot ? <Bot size={small ? 16 : 20} /> : name.split(/\s+/).slice(0, 2).map(part => part[0]).join('')}
  </span>
}

function httpsUrl(value?: string) {
  try {
    const url = new URL(value || '')
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined
  } catch { return undefined }
}

export function External({ url, children }: { url?: string; children: ReactNode }) {
  const safe = httpsUrl(url)
  if (!safe) return <span>{children}</span>
  return <a href={safe} target="_blank" rel="noopener noreferrer" onClick={event => {
    if (!desktop) return
    event.preventDefault()
    void api.openUrl(safe).catch(() => undefined)
  }}>{children}</a>
}

type MentionDirectory = {
  user?: Record<string, string>; role?: Record<string, string>; channel?: Record<string, string>
  lookupUser?: (id: string) => void
}
export const Mentions = createContext<MentionDirectory>({})

export function Emoji({ emoji }: { emoji: DiscordEmoji }) {
  const [failed, setFailed] = useState(false)
  const src = emoji.id && emojiUrl(emoji.id, emoji.animated)
  const label = emoji.name ? `:${emoji.name}:` : ':emoji:'
  if (!emoji.id) return <span className="unicode-emoji">{emoji.name}</span>
  return src && !failed ? <img className="discord-emoji" src={src} alt={label} title={label} loading="lazy"
    referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <span className="emoji-fallback" title={label}>{label}</span>
}

function Mention({ token }: { token: Extract<DiscordToken, { kind: 'mention' }> }) {
  const directory = useContext(Mentions)
  const label = directory[token.target]?.[token.id]
  const { lookupUser } = directory
  useEffect(() => {
    if (!label && token.target === 'user') lookupUser?.(token.id)
  }, [lookupUser, label, token.target, token.id])
  const prefix = token.target === 'channel' ? '#' : '@'
  return <span className="discord-mention" title={`${token.target} ${token.id}`}>{prefix}{label || `Unknown ${token.target}`}</span>
}

function Timestamp({ seconds, style }: { seconds: number; style: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (style !== 'R') return
    const timer = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(timer)
  }, [style])
  return <time className="discord-timestamp" title={formatDiscordTime(seconds, 'F')} dateTime={new Date(seconds * 1000).toISOString()}>
    {formatDiscordTime(seconds, style, now)}
  </time>
}

function Spoiler({ content, depth }: { content: string; depth: number }) {
  const [revealed, setRevealed] = useState(false)
  return <span className={`discord-spoiler${revealed ? ' revealed' : ''}`}>
    <span inert={!revealed} aria-hidden={!revealed}><RichText content={content} inline depth={depth + 1} /></span>
    {!revealed && <button type="button" aria-label="Reveal spoiler" onClick={() => setRevealed(true)} />}
  </span>
}

export function RichText({ content, inline = false, depth = 0 }: { content: string; inline?: boolean; depth?: number }) {
  const { source, tokens, plugin } = useMemo(() => prepareDiscordMarkdown(content, inline), [content, inline])
  if (depth > 6) return <>{content}</>
  const rendered = <Markdown remarkPlugins={[remarkGfm, plugin, remarkBreaks]} skipHtml components={{
    a: ({ href, children }) => <External url={href}>{children}</External>,
    img: ({ src, alt }) => {
      const url = discordMedia(src)
      return url ? <img className="message-inline-image" src={url} alt={alt || ''} loading="lazy" referrerPolicy="no-referrer" /> : <span>{alt}</span>
    },
    code: ({ className, children }) => {
      if (!className) return <code>{children}</code>
      const language = className.replace('language-', '')
      const text = String(children).replace(/\n$/, '')
      return <Suspense fallback={<pre>{text}</pre>}><CodeBlock language={language} text={text} /></Suspense>
    },
    pre: ({ children }) => <div className="code-block">{children}</div>,
    p: ({ children }) => inline ? <>{children}</> : <p>{children}</p>,
    span: ({ node, children }) => {
      const index = node?.properties.dataDiscordToken
      const token = index === undefined ? undefined : tokens[Number(index)]
      switch (token?.kind) {
        case 'mention': return <Mention token={token} />
        case 'emoji': return <Emoji emoji={token.emoji} />
        case 'time': return <Timestamp seconds={token.seconds} style={token.style} />
        case 'spoiler': return <Spoiler content={token.content} depth={depth} />
        case 'subtext': return <span className="discord-subtext"><RichText content={token.content} inline depth={depth + 1} /></span>
        default: return <span>{children}</span>
      }
    },
  }}>{source}</Markdown>
  return inline ? rendered : <div className="rich-text">{rendered}</div>
}

export function Attachments({ files }: { files: Attachment[] }) {
  return <div className="attachments">{files.map(file => {
    const url = discordMedia(file.url)
    const type = file.content_type || ''
    const description = file.description || file.filename
    let preview: ReactNode
    if (url && (type.startsWith('image/') && type !== 'image/svg+xml' || /\.(avif|gif|jpe?g|png|webp)$/i.test(file.filename))) {
      preview = <External url={url}><img src={url} alt={description} loading="lazy" referrerPolicy="no-referrer" /></External>
    } else if (url && type.startsWith('audio/')) preview = <audio src={url} aria-label={description} controls preload="none" />
    else if (url && type.startsWith('video/')) preview = <video src={url} aria-label={description} controls preload="none" />
    else preview = <span className="attachment-file"><File size={16} /><External url={url}>{file.filename}</External><span>{Math.max(1, Math.round(file.size / 1024))} KB</span>{url && <Download size={14} />}</span>
    if (file.filename.startsWith('SPOILER_')) return <details key={file.id}><summary>Reveal attachment spoiler</summary>{preview}</details>
    return <span key={file.id}>{preview}</span>
  })}</div>
}

export function Embeds({ embeds }: { embeds: Embed[] }) {
  return <>{embeds.map((embed, index) => <div className="message-card" key={index} style={{ borderInlineStartColor: color(embed.color) }}>
    {embed.author?.name && <div className="embed-author">{discordMedia(embed.author.proxy_icon_url || embed.author.icon_url) && <img src={discordMedia(embed.author.proxy_icon_url || embed.author.icon_url)} alt="" loading="lazy" referrerPolicy="no-referrer" />}<External url={embed.author.url}>{embed.author.name}</External></div>}
    {embed.title && <strong><External url={embed.url}>{embed.title}</External></strong>}
    {embed.description && <RichText content={embed.description} />}
    {!!embed.fields?.length && <div className="embed-fields">{embed.fields.map((field, i) =>
      <div key={i} className={field.inline ? 'embed-field-inline' : undefined}><strong><RichText content={field.name} inline /></strong><RichText content={field.value} /></div>)}</div>}
    {embed.thumbnail && <div className="embed-thumbnail"><ComponentMedia url={embed.thumbnail.proxy_url || embed.thumbnail.url} description="Embed thumbnail" /></div>}
    {embed.image && <ComponentMedia url={embed.image.proxy_url || embed.image.url} description="Embed image" />}
    {(embed.footer || embed.timestamp) && <small className="discord-subtext">{embed.footer?.text}{embed.footer && embed.timestamp && ' · '}{embed.timestamp && Number.isFinite(Date.parse(embed.timestamp)) && <time dateTime={embed.timestamp}>{new Date(embed.timestamp).toLocaleString()}</time>}</small>}
  </div>)}</>
}
const color = (value?: number) => value === undefined ? undefined : `#${(value & 0xffffff).toString(16).padStart(6, '0')}`

export function Components({ components, depth = 0, attachments = [] }: { components: Component[]; depth?: number; attachments?: Attachment[] }) {
  if (depth > 8) return null
  const mediaUrl = (url?: string) => url?.startsWith('attachment://') ? attachments.find(file => file.filename === url.slice(13))?.url : url
  return <>{components.map((component, index) => {
    const children = component.components?.length ? <Components components={component.components} depth={depth + 1} attachments={attachments} /> : null
    const key = component.id || index
    switch (component.type) {
      case 17: return <div className={`message-card component-container${component.accent_color === undefined ? ' no-accent' : ''}`} key={key} style={{ borderInlineStartColor: color(component.accent_color) }}>{children}</div>
      case 10: return <RichText key={key} content={component.content || ''} />
      case 14: return <hr key={key} className={component.spacing === 2 ? 'separator-large' : ''} style={component.divider === false ? { visibility: 'hidden' } : undefined} />
      case 9: return <div className="component-section" key={key}><div>{children}</div>{component.accessory && <Components components={[component.accessory]} depth={depth + 1} attachments={attachments} />}</div>
      case 1: return <div className="component-row" key={key}>{children}</div>
      case 2: {
        const label = typeof component.label === 'string' ? component.label : undefined
        const emoji = component.emoji as DiscordEmoji | undefined
        const icon = emoji && (emoji.id || emoji.name) ? <Emoji emoji={emoji} /> : null
        const body = <>{icon}{label || (!icon && (component.style === 5 ? 'Open link' : 'Button'))}</>
        return <span className="component-button" data-style={Number(component.style)} key={key}>{component.style === 5 && component.disabled !== true ? <External url={typeof component.url === 'string' ? component.url : undefined}>{body} <ExternalLink size={13} /></External> : <span aria-disabled="true" title="Interactions are handled by the bot application">{body}</span>}</span>
      }
      case 3: case 5: case 6: case 7: case 8: return <button key={key} type="button" className="secondary-button component-select" title="Interactions are handled by the bot application" disabled>{typeof component.placeholder === 'string' ? component.placeholder : 'Select an option'} <ChevronDown size={16} /></button>
      case 12: return <div className="component-gallery" key={key}>{component.items?.map((item, i) => <ComponentMedia key={i} url={mediaUrl(item.media.proxy_url || item.media.url)} description={item.description} spoiler={item.spoiler} />)}</div>
      case 11: return <ComponentMedia key={key} url={mediaUrl(component.media?.proxy_url || component.media?.url)} description={component.description} spoiler={component.spoiler} />
      case 13: {
        const file = <span className="attachment-file"><File size={16} /><External url={discordMedia(mediaUrl(component.file?.proxy_url || component.file?.url))}>{component.file?.url.split('/').pop() || 'Attached file'}</External></span>
        return component.spoiler ? <details key={key}><summary>Reveal file spoiler</summary>{file}</details> : <span key={key}>{file}</span>
      }
      default: return null
    }
  })}</>
}

function ComponentMedia({ url, description, spoiler }: { url?: string; description?: string; spoiler?: boolean }) {
  const safe = discordMedia(url)
  const media = safe ? /\.(mp4|webm|mov)(\?|$)/i.test(safe) ? <video src={safe} controls preload="none" aria-label={description || 'Component video'} />
    : <img src={safe} alt={description || 'Component media'} loading="lazy" referrerPolicy="no-referrer" /> : <span className="media-unavailable"><ImageOff size={16} /> Media preview unavailable</span>
  return spoiler ? <details><summary>Reveal media spoiler</summary>{media}</details> : media
}
