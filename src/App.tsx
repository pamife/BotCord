import { Activity, ChevronRight, Layers3, Minus, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings2, Square, X } from 'lucide-react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent } from 'react'
import { api, desktop, encodeFiles, errorText } from './api'
import { Accounts } from './Accounts'
import { Admin } from './Admin'
import { Developer } from './Developer'
import { Avatar } from './Content'
import { Chat } from './Chat'
import { ChannelIcon, Navigation } from './Navigation'
import type { Pane } from './Navigation'
import { Roster } from './Roster'
import { Settings } from './Settings'
import { Studio } from './Studio'
import { usePreferences } from './store'
import { channelName, discordMedia, displayName } from './types'
import { hasPermission, validId } from './messages'
import type { Member, Message } from './types'
import { BrandMark, IconButton, Modal } from './ui'
import { useWorkspace } from './useWorkspace'
import { EmojiScope } from './useEmojiCatalog'

export function App() {
  const [pane, setPane] = useState<Pane>('chat')
  const [dialog, setDialog] = useState('')
  const [filter, setFilter] = useState('')
  const [toast, setToast] = useState('')
  const [member, setMember] = useState<Member>()
  const [adminMember, setAdminMember] = useState<string>()
  const [indexed, setIndexed] = useState<Message[]>([])
  const [confirm, setConfirm] = useState<{ label: string; detail: string; run: () => Promise<void> }>()
  const [doing, setDoing] = useState(false)
  const [userId, setUserId] = useState('')
  const [dialogError, setDialogError] = useState('')
  const [update, setUpdate] = useState<{ version: string; notes?: string }>()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const preferences = usePreferences()
  const notify = useCallback((message: string) => {
    setToast(message)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(''), 4000)
  }, [])
  const ws = useWorkspace(notify, desktop)
  const favorite = preferences.favorites.includes(ws.key)
  const draft = preferences.drafts[ws.key] || ''
  const setDraft = (value: string) => {
    const drafts = { ...usePreferences.getState().drafts }
    delete drafts[ws.key]
    if (value) drafts[ws.key] = value
    preferences.set({ drafts: Object.fromEntries(Object.entries(drafts).slice(-100)) })
  }
  const toggleFavorites = () => preferences.set({ favorites: favorite ? preferences.favorites.filter(item => item !== ws.key) : [...preferences.favorites, ws.key] })
  const close = () => { setDialog(''); setDialogError('') }
  const selectPane = (next: Pane) => { setAdminMember(undefined); setPane(next) }
  const confirmAction = (label: string, detail: string, run: () => Promise<void>) => setConfirm({ label, detail, run })
  const search = useCallback(() => { setFilter(''); setDialog('search') }, [])
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); search() }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [search])
  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme
    document.documentElement.style.setProperty('--accent', preferences.accent)
  }, [preferences.accent, preferences.theme])
  const checkUpdate = useCallback(async (manual: boolean) => {
    try {
      const result = await api.checkUpdate()
      if (result.version) setUpdate({ version: result.version, notes: result.notes })
      else if (manual) notify(result.enabled ? 'BotCord is up to date.' : 'Use a signed installer build to receive automatic updates.')
    } catch (reason) { if (manual) notify(errorText(reason)) }
  }, [notify])
  useEffect(() => {
    if (!desktop || !preferences.checkUpdates) return
    const timer = setTimeout(() => { void checkUpdate(false) }, 2500)
    return () => clearTimeout(timer)
  }, [checkUpdate, preferences.checkUpdates])
  function resize(event: PointerEvent<HTMLDivElement>, edge: 'channelWidth' | 'rosterWidth') {
    event.currentTarget.setPointerCapture(event.pointerId)
    const starting = preferences[edge]
    const x = event.clientX
    const target = event.currentTarget
    const move = (next: globalThis.PointerEvent) => {
      const difference = (next.clientX - x) * (edge === 'channelWidth' ? 1 : -1)
      preferences.set({ [edge]: Math.min(380, Math.max(175, starting + difference)) })
    }
    const stop = () => { target.removeEventListener('pointermove', move); target.removeEventListener('lostpointercapture', stop) }
    target.addEventListener('pointermove', move)
    target.addEventListener('lostpointercapture', stop)
  }
  async function run(action: () => Promise<void>, hide = true) {
    setDoing(true)
    setDialogError('')
    try { await action(); if (hide) { close(); setConfirm(undefined) } }
    catch (error) { setDialogError(errorText(error)) }
    finally { setDoing(false) }
  }
  const paletteItems = [
    { label: 'Settings', icon: Settings2, action: () => selectPane('settings') },
    ...(desktop ? [{ label: 'Add bot account', icon: Plus, action: () => setDialog('accounts') }] : []),
    { label: 'Components Studio', icon: Layers3, action: () => selectPane('studio') },
    { label: 'Developer Console', icon: Activity, action: () => selectPane('inspector') },
    ...(ws.channelId ? [{ label: 'Jump to message by ID', icon: Search, action: () => { setUserId(''); setDialog('jump') } }] : []),
    ...ws.channels.filter(channel => channel.type !== 4).map(channel => ({
      label: channelName(channel), icon: () => <ChannelIcon type={channel.type} />, action: () => { ws.navigateChannel(channel.id); selectPane('chat') },
    })),
  ].filter(item => item.label.toLowerCase().includes(filter.toLowerCase())).slice(0, 30)
  const launch = () => setDialog('accounts')
  const showRoster = pane === 'chat' && preferences.roster && ws.guildId !== '@me'
  return <div className="app-shell" data-density={preferences.density} style={{ '--channel-width': `${preferences.channelWidth}px`, '--roster-width': `${preferences.rosterWidth}px` } as CSSProperties}>
    <header className="titlebar" data-tauri-drag-region>
      <div className="wordmark" data-tauri-drag-region><span className="brand-icon"><BrandMark size={20} /></span><strong>BotCord</strong><span className="titlebar-line" /> <small>WORKSPACE</small></div>
      <button className="global-search" onClick={search}><Search size={16} /><span>Search channels or commands</span><kbd>Ctrl K</kbd></button>
      <div className="titlebar-actions">
        <span className="environment"><i className={`status-dot ${ws.connection.state}`} />{ws.demo ? 'Demo mode' : ws.connection.state}</span>
        {desktop && <div className="window-controls"><IconButton label="Minimize" onClick={() => void getCurrentWindow().minimize()}><Minus size={16} /></IconButton><IconButton label="Toggle maximize" onClick={() => void getCurrentWindow().toggleMaximize()}><Square size={13} /></IconButton><IconButton label="Close BotCord" className="close-window" onClick={() => void getCurrentWindow().close()}><X size={17} /></IconButton></div>}
      </div>
    </header>
    <div className="app-body">
      <Navigation guilds={ws.guilds} guildId={ws.guildId} channels={ws.channels} channelId={ws.channelId} account={ws.account}
        demo={ws.demo} connection={ws.connection} pane={pane} onGuild={ws.navigateGuild} onChannel={ws.navigateChannel}
        onPane={selectPane} onSearch={search} onAccount={launch} onAdd={launch} onOpenDm={() => { setUserId(''); setDialog('dm') }} onGuildInfo={() => setDialog('guild')} />
      {preferences.channelPanel && <div className="resize-handle" onPointerDown={event => resize(event, 'channelWidth')} />}
      <main className="workspace-main"><EmojiScope.Provider value={{ accountId: ws.accountId, guildId: ws.guildId, guilds: ws.guilds, revisions: ws.emojiRevisions }}>
        {pane === 'chat' && <Chat key={ws.key} channel={ws.channel} guildName={ws.guild?.name} guildId={ws.guild?.id} accountId={ws.accountId} channels={ws.channels} members={ws.members}
          messages={ws.messages} self={ws.account?.id} draft={draft} setDraft={setDraft} busy={ws.loading}
          pendingOlder={ws.older} more={ws.more} roster={showRoster} toggleRoster={() => preferences.set({ roster: !preferences.roster })}
          favorite={favorite} toggleFavorite={toggleFavorites} botName={ws.account?.username || 'bot'} focusId={ws.focusId} roles={ws.roles} error={ws.messageError}
          actions={{ onSend: ws.send, onOlder: () => void ws.loadOlder(), onReact: (message, emoji, remove) => void ws.react(message, emoji, remove),
            onDelete: message => setConfirm({ label: 'Delete message', detail: 'Delete this message from the conversation?', run: () => ws.deleteMessage(message) }),
            onPins: () => { setIndexed([]); setDialog('pins'); void ws.getPins().then(setIndexed, reason => setDialogError(errorText(reason))) },
            onPin: message => { void ws.pin(message).then(() => notify('Message pinned'), reason => notify(errorText(reason))) },
            onJump: id => void ws.jump(id), notify,
            onArchives: () => { void ws.archive().then(items => notify(items.length ? `${items.length} threads added to the sidebar` : 'No accessible archived threads found'), reason => notify(errorText(reason))) },
          }} />}
        {pane === 'settings' && <Settings onAccounts={launch} connection={ws.connection} onUpdate={desktop ? () => void checkUpdate(true) : undefined}
          onClear={() => setConfirm({ label: 'Clear local data', detail: 'Clear drafts, favorites, read markers, recent channels, and the Studio draft?', run: async () => {
            preferences.set({ drafts: {}, read: {}, favorites: [], recent: [] })
            localStorage.removeItem('botcord-studio')
          } })} />}
        {pane === 'studio' && <Studio key={ws.accountId} channels={ws.channels} channelId={ws.channelId} demo={ws.demo} notify={notify} save={ws.sendStudio}
          load={ws.demo ? undefined : async (channel, id) => {
            const items = await api.message(ws.accountId, channel, id)
            const message = items.find(item => item.id === id && item.author.id === ws.accountId)
            if (!message) throw new Error('Choose a message owned by the active bot.')
            if (message.components?.length && ((message.flags || 0) & 32768)) return { components: message.components, flags: 32768 }
            if (message.embeds?.length) return { embeds: message.embeds }
            throw new Error('This message has no components or embeds to edit.')
          }} webhook={ws.demo ? undefined : async (payload, files) => api.webhook(ws.accountId, payload, await encodeFiles(files))} />}
        {pane === 'inspector' && <Developer key={ws.accountId} accountId={ws.accountId} demo={ws.demo} events={ws.events} guildId={ws.guild?.id}
          channel={ws.channel} context={ws.channelSet} request={data => api.developer(ws.accountId, data)} notify={notify} confirm={confirmAction} />}
        {pane === 'admin' && <Admin key={`${ws.accountId}:${ws.guildId}:${adminMember || ''}`} guild={ws.guild} context={ws.channelSet} members={ws.members}
          roles={ws.roles} channels={ws.channels} initialMember={adminMember} currentChannel={ws.channelId} request={data => api.admin(ws.accountId, data)} confirm={confirmAction} />}
      </EmojiScope.Provider></main>
      {showRoster && <><div className="resize-handle roster-resize" onPointerDown={event => resize(event, 'rosterWidth')} /><Roster members={ws.members} roles={ws.roles} query={ws.query} onQuery={ws.setQuery} memberError={ws.memberError}
        guildId={ws.guildId} roster={ws.memberRoster} total={ws.memberTotal} approximate={ws.channelSet?.guild.approximate_member_count}
        more={ws.moreMembers} paging={ws.pagingMembers} loadMore={() => void ws.loadMoreMembers()} onMember={value => { setMember(value); setDialog('member') }} /></>}
    </div>
    <footer className="statusbar">
      <IconButton label={preferences.channelPanel ? 'Hide channel sidebar' : 'Show channel sidebar'} onClick={() => preferences.set({ channelPanel: !preferences.channelPanel })}>{preferences.channelPanel ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}</IconButton>
      <span className="status-separator" /><span><i className={`status-dot ${ws.connection.state}`} />{ws.demo ? 'Demo workspace' : ws.connection.state}</span>
      {ws.connection.latency !== undefined && <span>{ws.connection.latency} ms</span>}
      <span className="status-spacer" /><span>BotCord {__APP_VERSION__}</span>
    </footer>
    {toast && <div role="status" className="toast"><BrandMark size={17} />{toast}<IconButton label="Dismiss notification" onClick={() => setToast('')}><X size={15} /></IconButton></div>}
    {dialog === 'search' && <Modal title="Search workspace" description="Find channels and actions in this workspace." onClose={close}>
      <input className="field" placeholder="Type a channel or action" aria-label="Search workspace" value={filter} onChange={event => setFilter(event.target.value)} onKeyDown={event => {
        if (event.key === 'Enter' && paletteItems[0]) { close(); paletteItems[0].action() }
      }} />
      <div className="palette-list">{paletteItems.map(({ label, icon: Icon, action }) => <button key={label} onClick={() => { close(); action() }}><Icon size={17} />{label}<ChevronRight size={14} /></button>)}{!paletteItems.length && <p className="muted">No matching channels or commands.</p>}</div>
    </Modal>}
    {dialog === 'accounts' && !confirm && <Modal title="Bot accounts" description="Choose the bot you want to operate, or open the synthetic workspace." onClose={close}>
      <Accounts accounts={ws.accounts} current={ws.accountId} connections={ws.connections} busy={doing} notify={notify}
        onDemo={() => { ws.activate(''); setPane('chat'); close() }}
        onSelect={id => { if (id !== ws.accountId) ws.activate(id); void ws.connect(id); setPane('chat'); close() }}
        onAdd={() => void run(async () => { await ws.addAccount(); setPane('chat') })}
        onDisconnect={id => void run(() => ws.disconnect(id), false)}
        onRemove={id => setConfirm({ label: 'Remove account', detail: 'Delete this bot’s saved credentials and conversation index from BotCord?', run: () => ws.removeAccount(id) })}
        onIntent={(id, value) => void run(async () => { await ws.changeIntent(id, value); if (ws.connections[id]?.state === 'online') await ws.connect(id) }, false)} />
      {dialogError && <p className="error">{dialogError}</p>}
    </Modal>}
    {dialog === 'dm' && <Modal title="Open a direct message" description="Enter a Discord user ID. Discord privacy settings determine availability." onClose={close}>
      <form className="stack" onSubmit={event => { event.preventDefault(); void run(() => ws.openDm(userId.trim())) }}><input className="field" aria-label="User ID" value={userId} onChange={event => setUserId(event.target.value)} required pattern="[0-9]{17,20}" /><button className="primary-button" disabled={doing}>Open conversation</button></form>
      {dialogError && <p className="error">{dialogError}</p>}
    </Modal>}
    {dialog === 'jump' && <Modal title="Jump to message" description="Enter the message ID from the selected conversation." onClose={close}>
      <form className="stack" onSubmit={event => { event.preventDefault(); if (validId(userId.trim())) { setPane('chat'); close(); void ws.jump(userId.trim()) } }}>
        <input className="field" aria-label="Message ID" inputMode="numeric" value={userId} onChange={event => setUserId(event.target.value)} />
        <button className="primary-button" disabled={!validId(userId.trim())}>Jump to message</button>
      </form>
    </Modal>}
    {dialog === 'guild' && ws.guild && <Modal title={ws.guild.name} description={ws.channelSet?.guild.description || ws.guild.description || 'Server information'} onClose={close}>
      {ws.guild.banner && <img className="guild-banner" alt={`${ws.guild.name} server banner`} src={discordMedia(`https://cdn.discordapp.com/banners/${ws.guild.id}/${ws.guild.banner}.webp?size=640`)} />}
      <dl className="shortcut-list"><dt>Server ID</dt><dd><code>{ws.guild.id}</code></dd><dt>Accessible channels</dt><dd>{ws.channels.filter(channel => channel.type !== 4).length}</dd></dl>
      {!ws.demo && <div className="dialog-actions"><button className="secondary-button" onClick={() => { close(); selectPane('admin') }}>Server administration</button></div>}
    </Modal>}
    {dialog === 'pins' && <Modal title="Pinned messages" description="Messages pinned in the current channel." onClose={close}>
      {dialogError && <p className="error">{dialogError}</p>}
      <div className="palette-list">{indexed.map(message => <div className="pin-row" key={message.id}><button onClick={() => { close(); void ws.jump(message.id) }}><strong>{displayName(message.author)}</strong>{message.content || 'Attachment or component'}</button>{hasPermission(ws.channel?.permissions, 51) && <IconButton label="Unpin message" onClick={() => void run(async () => { await ws.pin(message, true); setIndexed(current => current.filter(item => item.id !== message.id)) }, false)}><X size={15} /></IconButton>}</div>)}
        {!indexed.length && !dialogError && <p className="muted">No pinned messages.</p>}</div>
    </Modal>}
    {dialog === 'member' && member && <Modal title={member.nick || displayName(member.user)} description={`Discord user · ${member.user.id}`} onClose={close}>
      <Avatar user={member.user} guildId={ws.guild?.id} guildAvatar={member.avatar} /><p className="muted">{ws.roles.filter(role => member.roles.includes(role.id)).map(role => role.name).join(' · ') || 'No listed roles'}</p>
      {!ws.demo && !member.user.bot && <button className="secondary-button" onClick={() => void run(() => ws.openDm(member.user.id))}>Open direct message</button>}
      {!ws.demo && ws.channelSet && <button className="secondary-button" onClick={() => { setAdminMember(member.user.id); setPane('admin'); close() }}>Manage member</button>}
      {dialogError && <p className="error">{dialogError}</p>}
    </Modal>}
    {confirm && <Modal title={confirm.label} description={confirm.detail} onClose={() => { if (!doing) { setConfirm(undefined); setDialogError('') } }}>
      {dialogError && <p className="error">{dialogError}</p>}<div className="dialog-actions"><button className="secondary-button" onClick={() => setConfirm(undefined)} disabled={doing}>Cancel</button><button className="danger-button" onClick={() => void run(confirm.run)} disabled={doing}>{confirm.label}</button></div>
    </Modal>}
    {update && !dialog && !confirm && <Modal title={`BotCord ${update.version} is available`} description="BotCord verifies the installer signature before applying the update." onClose={() => { if (!doing) { setUpdate(undefined); setDialogError('') } }}>
      {update.notes && <pre className="release-notes">{update.notes}</pre>}
      {dialogError && <p className="error">{dialogError}</p>}
      <div className="dialog-actions"><button className="secondary-button" disabled={doing} onClick={() => setUpdate(undefined)}>Later</button>
        <button className="primary-button" disabled={doing} onClick={() => void run(async () => { await api.installUpdate(update.version); setUpdate(undefined) }, false)}>{doing ? 'Installing…' : 'Install update'}</button>
      </div>
    </Modal>}
  </div>
}
