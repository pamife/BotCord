import { Activity, AudioLines, Bot, ChevronDown, ChevronRight, Hash, Inbox, Layers3, Megaphone, Plus, RadioTower, Search, Settings2, ShieldCheck, Star } from 'lucide-react'
import { useState } from 'react'
import { Avatar } from './Content'
import { usePreferences } from './store'
import { channelName, discordMedia } from './types'
import type { Account, Channel, Connection, Guild } from './types'
import { IconButton } from './ui'

export type Pane = 'chat' | 'studio' | 'inspector' | 'settings' | 'admin'
type Props = {
  guilds: Guild[]; guildId: string; channels: Channel[]; channelId: string; account?: Account
  connection: Connection; demo: boolean; pane: Pane; onGuild: (id: string) => void; onChannel: (id: string) => void
  onPane: (pane: Pane) => void; onAccount: () => void; onSearch: () => void; onAdd: () => void; onOpenDm: () => void; onGuildInfo: () => void
}
export function ChannelIcon({ type, size = 17 }: { type?: number; size?: number }) {
  if (type === 1) return <Inbox size={size} />
  if (type === 2) return <AudioLines size={size} />
  if (type === 13) return <RadioTower size={size} />
  if (type === 5) return <Megaphone size={size} />
  if (type === 15 || type === 16) return <Layers3 size={size} />
  return <Hash size={size} />
}

export function Navigation(props: Props) {
  const { guilds, guildId, channels, channelId, account, connection, demo, pane, onGuild, onChannel, onPane, onAccount, onSearch, onAdd, onOpenDm, onGuildInfo } = props
  const preferences = usePreferences()
  const [closed, setClosed] = useState<string[]>([])
  const guild = guilds.find(item => item.id === guildId)
  const groups = channels.filter(channel => channel.type === 4)
  const scope = demo ? '' : account?.id || ''
  const favorites = channels.filter(channel => preferences.favorites.includes(`${scope}:${channel.id}`))
  const top = channels.filter(channel => channel.type !== 4 && !channels.some(parent => parent.id === channel.parent_id))
  const selectGuild = (id: string) => { onGuild(id); onPane('chat') }
  function channelEntry(channel: Channel, indent = 0) {
    const unread = !!channel.last_message_id && preferences.read[`${scope}:${channel.id}`] !== channel.last_message_id
    return <div key={channel.id}>
      <button type="button" className={`channel-row ${channel.id === channelId && pane === 'chat' ? 'selected' : ''}`} style={{ paddingInlineStart: 10 + indent * 12 }} onClick={() => { onChannel(channel.id); onPane('chat') }}>
        <ChannelIcon type={channel.type} /><span>{channelName(channel)}</span>
        {unread && channel.id !== channelId && <i className="unread-dot" aria-label="Unread" />}
      </button>
      {indent === 0 && channels.filter(child => child.parent_id === channel.id && child.type !== 4).map(child => channelEntry(child, 1))}
    </div>
  }
  return <>
    <nav className="server-rail" aria-label="Servers">
      <IconButton label="Direct messages" className={`rail-item rail-home ${guildId === '@me' ? 'rail-active' : ''}`} onClick={() => selectGuild('@me')}><Inbox size={21} /></IconButton>
      <span className="rail-divider" />
      {guilds.map((item, index) => {
        const image = item.icon && discordMedia(`https://cdn.discordapp.com/icons/${item.id}/${item.icon}.webp?size=64`)
        return <IconButton key={item.id} label={item.name} className={`rail-item server-tone-${index % 4} ${guildId === item.id ? 'rail-active' : ''}`} onClick={() => selectGuild(item.id)}>
          {image ? <img src={image} alt="" /> : item.name.split(/\s+/).slice(0, 2).map(word => word[0]).join('')}
        </IconButton>
      })}
      <IconButton label="Add bot account" className="rail-item rail-add" onClick={onAdd}><Plus size={19} /></IconButton>
      <div className="rail-bottom"><IconButton label="Settings" className={`rail-item ${pane === 'settings' ? 'rail-active' : ''}`} onClick={() => onPane('settings')}><Settings2 size={20} /></IconButton></div>
    </nav>
    {preferences.channelPanel && <aside className="channel-panel" aria-label="Channel navigation">
      <div className="workspace-title">
        <span className="eyebrow">{guildId === '@me' ? 'INBOX' : 'WORKSPACE'}</span>
        {guild ? <button className="workspace-info" onClick={onGuildInfo} aria-label="View server information"><strong>{guild.name}</strong><ChevronDown size={14} /></button>
          : <strong>{guildId === '@me' ? 'Direct messages' : 'BotCord'}</strong>}
      </div>
      <div className="workspace-scroll">
        <button type="button" className="channel-row quick-search" onClick={onSearch}><Search size={16} /><span>Find a channel</span><kbd>Ctrl K</kbd></button>
        {guildId === '@me' && !demo && <button className="channel-row" onClick={onOpenDm}><Plus size={16} /> Open DM</button>}
        {favorites.length > 0 && <section className="channel-group"><div className="category"><Star size={12} /> Favorites</div>{favorites.map(channel => channelEntry(channel, 1))}</section>}
        {top.length > 0 && <section className="channel-group">{top.map(channel => channelEntry(channel))}</section>}
        {groups.map(group => <section key={group.id} className="channel-group">
          <button type="button" className="category" aria-expanded={!closed.includes(group.id)} onClick={() => setClosed(current => current.includes(group.id) ? current.filter(id => id !== group.id) : [...current, group.id])}>
            {closed.includes(group.id) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}{group.name}
          </button>
          {!closed.includes(group.id) && channels.filter(channel => channel.parent_id === group.id).map(channel => channelEntry(channel))}
        </section>)}
        <section className="channel-group tools-group">
          <div className="category">Developer tools</div>
          <button className={`channel-row ${pane === 'studio' ? 'selected' : ''}`} onClick={() => onPane('studio')}><Layers3 size={17} /><span>Components Studio</span></button>
          <button className={`channel-row ${pane === 'inspector' ? 'selected' : ''}`} onClick={() => onPane('inspector')}><Activity size={17} /><span>Developer Console</span></button>
          {!demo && guild && <button className={`channel-row ${pane === 'admin' ? 'selected' : ''}`} onClick={() => onPane('admin')}><ShieldCheck size={17} /><span>Server administration</span></button>}
        </section>
      </div>
      <button className="account-switch" onClick={onAccount} aria-label="Switch bot account">
        {account ? <Avatar user={{ ...account, bot: true }} small /> : <span className="avatar avatar-small avatar-bot"><Bot size={16} /></span>}
        <span><strong>{account?.username || 'Bot accounts'}</strong><small><i className={`status-dot ${connection.state}`} />{demo ? 'Demo account' : connection.state}</small></span><ChevronDown size={15} />
      </button>
    </aside>}
  </>
}
