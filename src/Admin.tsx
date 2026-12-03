import { ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { errorText } from './api'
import { hasPermission, validId } from './messages'
import { channelName, displayName } from './types'
import type { Channel, ChannelSet, Guild, Member, Role } from './types'

type Action = {
  key: string; label: string; section: string; permission?: number; member?: boolean; target?: string; role?: boolean; channel?: boolean
  body?: Record<string, unknown>; danger?: boolean
}
const actions: Action[] = [
  { key: 'member', label: 'Look up member', section: 'Members', target: 'User ID' },
  { key: 'nickname', label: 'Change nickname', section: 'Members', permission: 27, member: true, body: { nick: '' } },
  { key: 'timeout', label: 'Set or clear timeout', section: 'Members', permission: 40, member: true },
  { key: 'kick', label: 'Kick member', section: 'Members', permission: 1, member: true, danger: true },
  { key: 'ban', label: 'Ban member', section: 'Members', permission: 2, member: true, danger: true },
  { key: 'unban', label: 'Unban user', section: 'Members', permission: 2, target: 'Banned user ID', danger: true },
  { key: 'bans', label: 'List bans', section: 'Members', permission: 2 },
  { key: 'member_role_add', label: 'Assign role', section: 'Roles', permission: 28, member: true, role: true },
  { key: 'member_role_remove', label: 'Remove role from member', section: 'Roles', permission: 28, member: true, role: true, danger: true },
  { key: 'role_create', label: 'Create role', section: 'Roles', permission: 28, body: { name: 'New role', permissions: '0' } },
  { key: 'role_update', label: 'Edit role', section: 'Roles', permission: 28, role: true, body: { name: 'Updated role' } },
  { key: 'role_delete', label: 'Delete role', section: 'Roles', permission: 28, role: true, danger: true },
  { key: 'channel_create', label: 'Create channel or category', section: 'Channels', permission: 4, body: { name: 'new-channel', type: 0 } },
  { key: 'channel_update', label: 'Edit channel or category', section: 'Channels', permission: 4, channel: true, body: { name: 'updated-channel' } },
  { key: 'channel_delete', label: 'Delete channel or category', section: 'Channels', permission: 4, channel: true, danger: true },
  { key: 'overwrite_set', label: 'Set permission overwrite', section: 'Channels', permission: 28, channel: true, target: 'Role or user ID', body: { type: 0, allow: '0', deny: '0' } },
  { key: 'overwrite_delete', label: 'Remove permission overwrite', section: 'Channels', permission: 28, channel: true, target: 'Role or user ID', danger: true },
  { key: 'audit', label: 'View audit log', section: 'Server', permission: 7 },
  { key: 'guild_update', label: 'Edit server settings', section: 'Server', permission: 5, body: { description: '' } },
  { key: 'webhooks', label: 'List channel webhooks', section: 'Webhooks', permission: 29, channel: true },
  { key: 'webhook_create', label: 'Create webhook', section: 'Webhooks', permission: 29, channel: true, body: { name: 'BotCord' } },
  { key: 'webhook_update', label: 'Rename webhook', section: 'Webhooks', permission: 29, channel: true, target: 'Webhook ID', body: { name: 'BotCord' } },
  { key: 'webhook_delete', label: 'Delete webhook', section: 'Webhooks', permission: 29, channel: true, target: 'Webhook ID', danger: true },
]

type Props = {
  guild?: Guild; context?: ChannelSet; members: Member[]; roles: Role[]; channels: Channel[]
  initialMember?: string; currentChannel: string; request: (data: Record<string, unknown>) => Promise<unknown>
  confirm: (label: string, detail: string, execute: () => Promise<void>) => void
}
export function Admin(props: Props) {
  const [action, setAction] = useState(props.initialMember ? actions[1] : actions[0])
  const [target, setTarget] = useState(props.initialMember || '')
  const [roleId, setRoleId] = useState('')
  const [channelId, setChannelId] = useState(props.currentChannel)
  const [raw, setRaw] = useState(JSON.stringify(action.body || {}, null, 2))
  const [minutes, setMinutes] = useState(10)
  const [result, setResult] = useState<unknown>()
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const guild = props.context?.guild || props.guild
  const channel = props.channels.find(item => item.id === channelId)
  const permissions = action.channel ? channel?.permissions : props.context?.guildPermissions
  const chosen = props.members.find(item => item.user.id === target)
  const own = props.context?.self
  const rank = (ids?: string[]) => props.roles.filter(role => ids?.includes(role.id)).sort(compareRoles)[0]
  const botRole = rank(own?.roles)
  const memberRole = rank(chosen?.roles)
  const requestedRole = props.roles.find(role => role.id === roleId)
  const owner = guild?.owner_id === own?.user.id
  const hierarchy = action.member && (target === own?.user.id || target === guild?.owner_id ||
    !owner && !!chosen && (!botRole || !!memberRole && compareRoles(botRole, memberRole) >= 0))
  const missingRole = action.role && !!requestedRole && (requestedRole.managed || requestedRole.id === guild?.id ||
    !owner && (!botRole || compareRoles(botRole, requestedRole) >= 0))
  const missing = action.permission !== undefined && !hasPermission(permissions, action.permission)
  function select(key: string) {
    const next = actions.find(item => item.key === key)
    if (!next) return
    setAction(next)
    setRaw(JSON.stringify(next.body || {}, null, 2))
    setProblem('')
    setResult(undefined)
  }
  async function execute(confirmed: boolean) {
    let payload: unknown
    try {
      payload = action.key === 'timeout' ? { communication_disabled_until: minutes > 0 ? new Date(Date.now() + minutes * 60_000).toISOString() : null } : JSON.parse(raw)
    } catch { setProblem('Enter a valid JSON object.'); return }
    setBusy(true)
    setProblem('')
    setResult(undefined)
    try { setResult((await props.request({ guildId: guild?.id, action: action.key, target, roleId, channelId, payload, confirmed })) ?? { status: 'Completed' }) }
    catch (reason) { setProblem(errorText(reason)) }
    finally { setBusy(false) }
  }
  return <section className="tool-pane">
    <header className="tool-header"><ShieldCheck size={20} /><div><h1>Server administration</h1><p>{guild?.name || 'Select a server'}</p></div></header>
    {!props.context ? <div className="empty-state"><ShieldCheck size={34} /><h2>Choose a live server</h2><p>Administration is available for servers accessible to a connected bot.</p></div> : <div className="tool-content admin-grid">
      <form className="stack" onSubmit={event => {
        event.preventDefault()
        if (action.danger) props.confirm(action.label, `Apply this change in ${guild?.name}?`, () => execute(true))
        else void execute(false)
      }}>
        <label className="stack">Action<select className="field" value={action.key} onChange={event => select(event.target.value)}>{[...new Set(actions.map(item => item.section))].map(group => <optgroup key={group} label={group}>{actions.filter(item => item.section === group).map(item => <option value={item.key} key={item.key}>{item.label}</option>)}</optgroup>)}</select></label>
        {(action.target || action.member) && <label className="stack">{action.target || 'Member ID'}<input className="field" list="admin-members" placeholder="Discord user ID" value={target} onChange={event => setTarget(event.target.value.trim())} required />
          <datalist id="admin-members">{props.members.map(member => <option value={member.user.id} label={member.nick || displayName(member.user)} key={member.user.id} />)}</datalist></label>}
        {action.role && <label className="stack">Role<select className="field" required value={roleId} onChange={event => setRoleId(event.target.value)}><option value="">Select a role</option>{[...props.roles].sort(compareRoles).map(role => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>}
        {action.channel && <label className="stack">Channel<select className="field" required value={channelId} onChange={event => setChannelId(event.target.value)}><option value="">Select a channel</option>{props.channels.map(item => <option value={item.id} key={item.id}>{channelName(item)}</option>)}</select></label>}
        {action.key === 'timeout' && <label className="stack">Minutes (0 clears the timeout)<input className="field" type="number" min={0} max={40319} value={minutes} onChange={event => setMinutes(Number(event.target.value))} required /></label>}
        {action.body && <><label className="stack">Request fields<textarea className="field json-editor" aria-label="Request JSON" value={raw} onChange={event => setRaw(event.target.value)} spellCheck={false} /></label>
          {action.key === 'channel_create' && <p className="muted small-text">Channel types include text (0), voice (2), category (4), announcement (5), stage (13), forum (15), and media (16).</p>}
          {action.key === 'overwrite_set' && <p className="muted small-text">Use type 0 for roles or 1 for members. The permission calculator is in Developer Console.</p>}</>}
        {missing && <p className="error">The bot is missing the required permission{action.channel ? ' in this channel' : ''}.</p>}
        {hierarchy && <p className="error">Discord’s role hierarchy restricts this member action.</p>}
        {missingRole && <p className="error">Choose a non-managed role below the bot’s highest role.</p>}
        {problem && <p className="error" role="alert">{problem}</p>}
        <button className="primary-button" disabled={busy || missing || hierarchy || missingRole || (!!action.channel && !channel) ||
          (!!action.role && !roleId) || (!!(action.target || action.member) && !validId(target))}>{busy ? 'Working…' : action.label}</button>
      </form>
      <div className="tool-results"><h2>Result</h2>{result === undefined ? <p className="muted">Discord responses appear here.</p> : <pre>{JSON.stringify(result, null, 2)}</pre>}</div>
    </div>}
  </section>
}

function compareRoles(a: Role, b: Role) {
  return b.position - a.position || a.id.length - b.id.length || a.id.localeCompare(b.id)
}
