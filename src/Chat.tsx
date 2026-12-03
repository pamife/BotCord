import { ArrowDown, ArrowUp, AtSign, ChevronDown, CirclePlus, Ellipsis, Hash, Pin, Reply, Send, SmilePlus, Star, UsersRound, X } from 'lucide-react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Attachments, Avatar, Components, Embeds, Emoji, Mentions, RichText } from './Content'
import { ChannelIcon } from './Navigation'
import { channelName, displayName, isChat } from './types'
import type { Channel, Member, Message, Role } from './types'
import { useMentionDirectory } from './useMentionDirectory'
import { reactionEmoji } from './emojiFormat'
import { IconButton, Menu, Modal } from './ui'
import { hasPermission, messageLink } from './messages'

export type ChatActions = {
  onSend: (content: string, files: File[], reply?: Message, editing?: Message, massMentions?: boolean) => Promise<void>
  onOlder: () => void; onReact: (message: Message, emoji: string, remove: boolean) => void; onDelete: (message: Message) => void
  onPins: () => void; onPin: (message: Message) => void; onJump: (id: string) => void; notify: (message: string) => void
  onArchives: () => void
}
export function Chat({ channel, guildName, guildId, accountId, channels, members, messages, self, draft, setDraft, actions, busy, pendingOlder, more, roster, toggleRoster, favorite, toggleFavorite, botName, focusId, roles, error }: {
  channel?: Channel; guildName?: string; guildId?: string; messages: Message[]; self?: string; draft: string; setDraft: (draft: string) => void
  accountId: string; channels: Channel[]; members: Member[]
  actions: ChatActions; busy: boolean; pendingOlder: boolean; more: boolean; roster: boolean; toggleRoster: () => void
  favorite: boolean; toggleFavorite: () => void; botName: string; focusId?: string; roles: Role[]; error: string
}) {
  const view = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const preserve = useRef<{ id: string; offset: number } | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [reply, setReply] = useState<Message>()
  const [editing, setEditing] = useState<Message>()
  const [submitting, setSubmitting] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [nearBottom, setNearBottom] = useState(true)
  const [showEmpty, setShowEmpty] = useState(false)
  const [reacting, setReacting] = useState<string>()
  const [confirmMentions, setConfirmMentions] = useState(false)
  const [massMentions, setMassMentions] = useState(false)
  const mentions = useMentionDirectory(accountId, guildId, members, messages, roles, channels)
  const chat = isChat(channel)
  const allowed = !!channel && (channel.type === 1 || hasPermission(channel.permissions, [10, 11, 12].includes(channel.type) ? 38 : 11))
  const canModerate = hasPermission(channel?.permissions, 13)
  const canPin = hasPermission(channel?.permissions, 51)
  const name = channelName(channel)
  const lastId = messages.at(-1)?.id
  const virtual = useVirtualizer({
    count: messages.length, getScrollElement: () => view.current, estimateSize: () => 82, overscan: 10,
    getItemKey: index => messages[index]?.id || index,
    scrollPaddingStart: 10,
  })
  useEffect(() => {
    if (busy) return
    const saved = preserve.current
    if (saved && !pendingOlder) {
      const index = messages.findIndex(message => message.id === saved.id)
      if (index >= 0) virtual.scrollToIndex(index, { align: 'start' })
      preserve.current = null
    } else if (nearBottom && !saved && messages.length) {
      const frame = requestAnimationFrame(() => { if (view.current) view.current.scrollTop = view.current.scrollHeight })
      return () => cancelAnimationFrame(frame)
    }
  }, [busy, lastId, messages, nearBottom, pendingOlder, virtual])
  useEffect(() => {
    if (!focusId) return
    const index = messages.findIndex(message => message.id === focusId)
    if (index >= 0) virtual.scrollToIndex(index, { align: 'center' })
  }, [focusId, messages, virtual])
  useEffect(() => {
    const timeout = setTimeout(() => setShowEmpty(!busy), busy ? 0 : 90)
    return () => clearTimeout(timeout)
  }, [busy])
  function goOlder() {
    if (pendingOlder || !more) return
    const first = virtual.getVirtualItems().find(item => item.end > (view.current?.scrollTop || 0))
    if (first) preserve.current = { id: messages[first.index].id, offset: first.start }
    actions.onOlder()
  }
  async function submit(event?: FormEvent) {
    event?.preventDefault()
    if ((!draft.trim() && !files.length) || !allowed || submitting) return
    setSubmitting(true)
    try {
      await actions.onSend(draft, files, reply, editing, massMentions && !editing && /@(everyone|here)\b/.test(draft))
      setDraft('')
      setFiles([])
      setReply(undefined)
      setEditing(undefined)
      setMassMentions(false)
      setNearBottom(true)
      input.current?.focus()
    } catch (reason) { actions.notify(reason instanceof Error ? reason.message : String(reason)) }
    finally { setSubmitting(false) }
  }
  const clipboard = (text: string) => { void navigator.clipboard.writeText(text).then(() => actions.notify('Copied to clipboard'), () => actions.notify('Clipboard unavailable')) }
  return <Mentions.Provider value={mentions}><section className="conversation" aria-label="Conversation">
    <header className="conversation-header">
      <span className="conversation-heading-icon"><ChannelIcon type={channel?.type} size={21} /></span>
      <div className="conversation-title"><div>{guildName && <span>{guildName}<ChevronDown size={11} /></span>}<strong>{channel ? name : 'Workspace'}</strong></div>
        {channel?.topic && <small title={channel.topic}>{channel.topic}</small>}
      </div>
      {channel && <div className="conversation-tools">
        <IconButton label={favorite ? 'Remove favorite' : 'Favorite channel'} className={favorite ? 'active-tool' : ''} onClick={toggleFavorite}><Star size={17} fill={favorite ? 'currentColor' : 'none'} /></IconButton>
        {chat && <IconButton label="Pinned messages" onClick={actions.onPins}><Pin size={17} /></IconButton>}
        {channel.type !== 1 && <IconButton label={roster ? 'Hide members' : 'Show members'} className={roster ? 'active-tool' : ''} onClick={toggleRoster}><UsersRound size={18} /></IconButton>}
        <Menu label="Channel actions" icon={<Ellipsis size={19} />} items={[
          { label: 'Copy channel ID', action: () => clipboard(channel.id) },
          ...(guildId && [0, 5, 15, 16].includes(channel.type) ? [{ label: 'Browse archived threads', action: actions.onArchives }] : []),
        ]} />
      </div>}
    </header>
    {!chat ? <div className="empty-state"><ChannelIcon type={channel?.type} size={35} /><h2>{channel ? name : 'Choose a conversation'}</h2><p>{channel ? 'Channel information and accessible threads appear in the sidebar. Select a text channel or thread to chat.' : 'Select a server channel or a direct message.'}</p>{channel?.topic && <p>{channel.topic}</p>}</div>
      : <>
        <div className="message-scroll" ref={view} onScroll={event => {
          const element = event.currentTarget
          setNearBottom(element.scrollHeight - element.scrollTop - element.clientHeight < 110)
          if (element.scrollTop <= 24 && element.scrollHeight > element.clientHeight) goOlder()
        }}>
          {busy ? <div className="skeletons" role="status" aria-label="Loading messages">{[0, 1, 2, 3].map(key => <i key={key} />)}</div>
            : error ? <div className="empty-state"><Hash size={32} /><h2>Messages unavailable</h2><p>{error}</p></div>
            : <>
              <div className="chat-intro">
                <div className="chat-intro-icon"><ChannelIcon type={channel?.type} size={27} /></div>
                <h1>{channel?.type === 1 ? name : `#${name}`}</h1>
                <p>{channel?.topic || (showEmpty && !messages.length ? 'This conversation has no messages yet.' : 'Conversation history')}</p>
              </div>
              {more && <button className="load-history" onClick={goOlder} disabled={pendingOlder}><ArrowUp size={14} /> {pendingOlder ? 'Loading history…' : 'Load earlier messages'}</button>}
              <div className="virtual-list" style={{ height: virtual.getTotalSize() }}>
                {virtual.getVirtualItems().map(row => {
                  const message = messages[row.index]
                  const date = new Date(message.timestamp)
                  const previous = messages[row.index - 1]
                  const newDate = !previous || new Date(previous.timestamp).toDateString() !== date.toDateString()
                  const grouped = !newDate && previous?.author.id === message.author.id && !message.message_reference && !previous?.components?.length && date.getTime() - Date.parse(previous.timestamp) < 300000
                  const owned = message.author.id === self
                  return <div key={row.key} className="virtual-row" data-index={row.index} ref={virtual.measureElement} style={{ transform: `translateY(${row.start}px)` }}>
                    {newDate && <div className="day-divider"><span>{date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</span></div>}
                    <article className={`message ${grouped ? 'message-grouped' : ''} ${focusId === message.id ? 'message-highlight' : ''}`}>
                      {message.message_reference && <div className="reply-preview"><button type="button" className="reply-jump" onClick={() => actions.onJump(message.message_reference!.message_id)}><Reply size={13} /><strong>{message.referenced_message ? message.referenced_message.member?.nick || mentions.user[message.referenced_message.author.id] || displayName(message.referenced_message.author) : 'Referenced message'}</strong></button>
                        {message.referenced_message && <span className="reply-preview-content">{message.referenced_message.content ? <RichText content={message.referenced_message.content.split('\n')[0]} inline /> : 'Attachment or component'}</span>}</div>}
                      <div className="message-avatar">{!grouped && <Avatar user={message.author} guildId={guildId} guildAvatar={message.member?.avatar} />}</div>
                      <div className="message-body">
                        {!grouped && <div className="message-meta"><strong>{message.member?.nick || mentions.user[message.author.id] || displayName(message.author)}</strong>{message.author.bot && <span className="app-tag">APP</span>}<time dateTime={message.timestamp} title={date.toLocaleString()}>{date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</time></div>}
                        {message.content && <RichText content={message.content} />}
                        {!!message.components?.length && <Components components={message.components} attachments={message.attachments} />}
                        {!!message.embeds?.length && <Embeds embeds={message.embeds} />}
                        {!!message.attachments?.length && !((message.flags || 0) & 32768) && <Attachments files={message.attachments} />}
                        {(!message.content && !message.components?.length && !message.embeds?.length && !message.attachments?.length) && <small className="muted">Message content unavailable</small>}
                        {message.edited_timestamp && <small className="edited">edited</small>}
                        {!!message.reactions?.length && <div className="reactions">{message.reactions.map(({ count, me, emoji }) => <button key={emoji.id || emoji.name} className={me ? 'reaction-active' : ''} aria-pressed={me} onClick={() => actions.onReact(message, reactionEmoji({ ...emoji, id: emoji.id ?? null }), me)}><Emoji emoji={{ ...emoji, id: emoji.id ?? null }} /><span>{count}</span></button>)}</div>}
                        {reacting === message.id && <div className="reactions quick-reactions">{['👍', '❤️', '🚀', '👀', '✅'].map(emoji => <button key={emoji} onClick={() => { actions.onReact(message, emoji, false); setReacting(undefined) }}>{emoji}</button>)}</div>}
                      </div>
                      <div className="message-tools">
                        <IconButton label="Add reaction" onClick={() => setReacting(current => current === message.id ? undefined : message.id)}><SmilePlus size={16} /></IconButton>
                        {allowed && <IconButton label="Reply to message" onClick={() => { setEditing(undefined); setReply(message); input.current?.focus() }}><Reply size={17} /></IconButton>}
                        <Menu label="Message actions" icon={<Ellipsis size={17} />} items={[
                          ...(owned && !message.components?.length ? [{ label: 'Edit message', action: () => { setReply(undefined); setEditing(message); setDraft(message.content); input.current?.focus() } }] : []),
                          ...(canPin ? [{ label: 'Pin message', action: () => actions.onPin(message) }] : []),
                          { label: 'Copy message ID', action: () => clipboard(message.id) },
                          { label: 'Copy message link', action: () => clipboard(messageLink(message, guildId)) },
                          { label: 'Copy message JSON', action: () => clipboard(JSON.stringify(message, null, 2)) },
                          ...(owned || canModerate ? [{ label: 'Delete message', danger: true, action: () => actions.onDelete(message) }] : []),
                        ]} />
                      </div>
                    </article>
                  </div>
                })}
              </div>
            </>}
        </div>
        {!nearBottom && <button className="jump-bottom secondary-button" onClick={() => { if (view.current) view.current.scrollTop = view.current.scrollHeight }}><ArrowDown size={15} /> Jump to latest</button>}
        <form className={`composer-wrap ${dragging ? 'drop-active' : ''}`} onSubmit={submit}
          onDragOver={event => { if (allowed && !editing) { event.preventDefault(); setDragging(true) } }}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false) }}
          onDrop={event => { event.preventDefault(); setDragging(false); if (allowed && !editing) setFiles(existing => [...existing, ...event.dataTransfer.files].slice(0, 10)) }}>
          {(reply || editing) && <div className="composer-context">{editing ? 'Editing message' : `Replying to ${displayName(reply!.author)}`}<IconButton label="Cancel reply or edit" onClick={() => { if (editing) setDraft(''); setReply(undefined); setEditing(undefined) }}><X size={15} /></IconButton></div>}
          {!!files.length && <div className="file-tray">{files.map((file, index) => <span key={index}>{file.name}<IconButton label={`Remove ${file.name}`} onClick={() => setFiles(current => current.filter((_, i) => i !== index))}><X size={13} /></IconButton></span>)}</div>}
          <div className="composer">
            <IconButton label="Add attachment" disabled={!allowed || !!editing} onClick={() => picker.current?.click()}><CirclePlus size={21} /></IconButton>
            <input ref={picker} type="file" multiple hidden onChange={event => { setFiles(existing => [...existing, ...Array.from(event.currentTarget.files || [])].slice(0, 10)); event.currentTarget.value = '' }} />
            <textarea aria-label="Message" ref={input} rows={1} maxLength={2000} value={draft} disabled={!allowed} placeholder={allowed ? `Message ${channel?.type === 1 ? name : '#' + name}` : 'Sending is unavailable in this channel'}
              onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit() } }} />
            {hasPermission(channel?.permissions, 17) && !editing && /@(everyone|here)\b/.test(draft) && <IconButton label={massMentions ? 'Disable mass mentions' : 'Allow mass mentions for this message'}
              aria-pressed={massMentions} className={massMentions ? 'active-tool' : ''} onClick={() => { if (massMentions) setMassMentions(false); else setConfirmMentions(true) }}><AtSign size={17} /></IconButton>}
            <button type="submit" className="primary-button send-button" aria-label="Send message" disabled={!allowed || submitting || (!draft.trim() && !files.length)}><Send size={16} /></button>
          </div>
          <div className="composer-hint"><span>Sending as <strong>{botName}</strong></span><span><kbd>Enter</kbd> to send <i /> <kbd>Shift Enter</kbd> for a new line</span></div>
        </form>
      </>}
    {confirmMentions && <Modal title="Allow mass mentions?" description="Discord may notify channel members when this message contains @everyone or @here." onClose={() => setConfirmMentions(false)}>
      <div className="dialog-actions"><button className="secondary-button" onClick={() => setConfirmMentions(false)}>Cancel</button><button className="danger-button" onClick={() => { setMassMentions(true); setConfirmMentions(false) }}>Allow this message</button></div>
    </Modal>}
  </section></Mentions.Provider>
}
