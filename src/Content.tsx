import type { ReactNode } from 'react'
import { Bot, Download, ExternalLink, File, ImageOff } from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { PrismLight } from 'react-syntax-highlighter'
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash'
import javascript from 'react-syntax-highlighter/dist/esm/languages/prism/javascript'
import typescript from 'react-syntax-highlighter/dist/esm/languages/prism/typescript'
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json'
import rust from 'react-syntax-highlighter/dist/esm/languages/prism/rust'
import vscDarkPlus from 'react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus'
import { api, desktop } from './api'
import { discordMedia, displayName } from './types'
import type { Attachment, Component, Embed, User } from './types'

for (const [name, syntax] of Object.entries({ bash, javascript, typescript, json, rust })) PrismLight.registerLanguage(name, syntax)

const tones = ['violet', 'mint', 'amber', 'blue', 'pink']
export function Avatar({ user, small }: { user: User; small?: boolean }) {
  const name = displayName(user)
  const tone = tones[Number(user.id.slice(-3)) % tones.length] || 'violet'
  const url = user.avatar && discordMedia(`https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.webp?size=64`)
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

export function RichText({ content }: { content: string }) {
  const marked = content
    .replace(/<(@[!&]?|#)(\d{17,20})>/g, (_, prefix: string, id: string) => `\`${prefix === '#' ? '#' : '@'}${id}\``)
    .replace(/<(a?):([\w]+):(\d{17,20})>/g, (_, animated: string, name: string, id: string) => `![:${name}:](https://cdn.discordapp.com/emojis/${id}.${animated ? 'gif' : 'webp'}?size=32)`)
  return <div className="rich-text"><Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
    a: ({ href, children }) => <External url={href}>{children}</External>,
    img: ({ src, alt }) => {
      const url = discordMedia(src)
      return url ? <img className="message-inline-image" src={url} alt={alt || ''} loading="lazy" referrerPolicy="no-referrer" /> : <span>{alt}</span>
    },
    code: ({ className, children }) => {
      if (!className) return <code>{children}</code>
      const aliases: Record<string, string> = { js: 'javascript', ts: 'typescript', sh: 'bash', rs: 'rust' }
      const language = className.replace('language-', '')
      return <PrismLight PreTag="div" language={aliases[language] || language} style={vscDarkPlus}>{String(children).trimEnd()}</PrismLight>
    },
    pre: ({ children }) => <div className="code-block">{children}</div>,
    p: ({ children }) => <p>{Array.isArray(children) || typeof children === 'string'
      ? (Array.isArray(children) ? children : [children]).flatMap((child, index) => typeof child === 'string'
        ? child.split(/(\|\|[^|]+\|\|)/).map((text, part) => text.startsWith('||') && text.endsWith('||')
          ? <details className="spoiler" key={`${index}-${part}`}><summary>Spoiler</summary>{text.slice(2, -2)}</details> : text)
        : [child])
      : children}</p>,
  }}>{marked}</Markdown></div>
}

export function Attachments({ files }: { files: Attachment[] }) {
  return <div className="attachments">{files.map(file => {
    const url = discordMedia(file.url)
    if (url && file.content_type?.startsWith('image/') && file.content_type !== 'image/svg+xml')
      return <External key={file.id} url={url}><img src={url} alt={file.filename} loading="lazy" referrerPolicy="no-referrer" /></External>
    if (url && file.content_type?.startsWith('audio/')) return <audio key={file.id} src={url} aria-label={file.filename} controls preload="none" />
    if (url && file.content_type?.startsWith('video/')) return <video key={file.id} src={url} aria-label={file.filename} controls preload="none" />
    return <span className="attachment-file" key={file.id}><File size={16} /><External url={url}>{file.filename}</External><span>{Math.max(1, Math.round(file.size / 1024))} KB</span>{url && <Download size={14} />}</span>
  })}</div>
}

export function Embeds({ embeds }: { embeds: Embed[] }) {
  return <>{embeds.map((embed, index) => <div className="message-card" key={index} style={{ borderInlineStartColor: color(embed.color) }}>
    {embed.title && <strong>{embed.title}</strong>}
    {embed.description && <RichText content={embed.description} />}
    {embed.fields?.map((field, i) => <div key={i}><strong>{field.name}</strong><RichText content={field.value} /></div>)}
    {embed.footer && <small>{embed.footer.text}</small>}
  </div>)}</>
}
const color = (value?: number) => value === undefined ? undefined : `#${(value & 0xffffff).toString(16).padStart(6, '0')}`

export function Components({ components, depth = 0 }: { components: Component[]; depth?: number }) {
  if (depth > 8) return null
  return <>{components.map((component, index) => {
    const children = component.components?.length ? <Components components={component.components} depth={depth + 1} /> : null
    const key = component.id || index
    switch (component.type) {
      case 17: return <div className="message-card" key={key} style={{ borderInlineStartColor: color(component.accent_color) }}>{children}</div>
      case 10: return <RichText key={key} content={component.content || ''} />
      case 14: return <hr key={key} className={component.spacing === 2 ? 'separator-large' : ''} style={component.divider === false ? { visibility: 'hidden' } : undefined} />
      case 9: return <div className="component-section" key={key}><div>{children}</div>{component.accessory && <Components components={[component.accessory]} depth={depth + 1} />}</div>
      case 1: return <div className="component-row" key={key}>{children}</div>
      case 2: return <span className="component-button" key={key}>{component.style === 5 && component.disabled !== true ? <External url={typeof component.url === 'string' ? component.url : undefined}>{component.label || 'Open link'} <ExternalLink size={13} /></External> : <span title="Interactions are handled by the bot application">{component.label || 'Button'}</span>}</span>
      case 3: case 5: case 6: case 7: case 8: return <button key={key} type="button" className="secondary-button" disabled>{component.placeholder || 'Select an option'}</button>
      case 12: return <div className="component-gallery" key={key}>{component.items?.map((item, i) => <ComponentMedia key={i} url={item.media.url} description={item.description} spoiler={item.spoiler} />)}</div>
      case 11: return <ComponentMedia key={key} url={component.media?.url} description={component.description} spoiler={component.spoiler} />
      case 13: return <span key={key} className="attachment-file"><File size={16} /><External url={discordMedia(component.file?.url)}>{component.file?.url.split('/').pop() || 'Attached file'}</External></span>
      default: return null
    }
  })}</>
}

function ComponentMedia({ url, description, spoiler }: { url?: string; description?: string; spoiler?: boolean }) {
  const safe = discordMedia(url)
  const media = safe ? <img src={safe} alt={description || 'Component media'} loading="lazy" referrerPolicy="no-referrer" /> : <span className="media-unavailable"><ImageOff size={16} /> Media preview unavailable</span>
  return spoiler ? <details><summary>Reveal media spoiler</summary>{media}</details> : media
}
