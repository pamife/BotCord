import type { Member, Presence, Role, Signal } from './types'

export function compareRoles(a: Role, b: Role) {
  // At equal positions the older (smaller) Discord snowflake ranks higher.
  return b.position - a.position || a.id.length - b.id.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}
export const memberName = (member: Member) => member.nick || member.user.global_name || member.user.username
export function roleColor(roles: Role[]) {
  return roles.map(role => role.colors?.primary_color ?? role.color).find(Boolean)
}

type Snapshot = {
  total?: number; canTrackPresence: boolean; presenceComplete: boolean; membershipComplete: boolean
  members: Member[]; presences: { id: string; status: Presence }[]
}
export type GuildRoster = {
  total?: number; canTrackPresence: boolean; presenceComplete: boolean
  membershipComplete: boolean; known?: Set<string>; initial: Member[]
  status: Record<string, Presence>; updates: Record<string, Partial<Member> | null>
}
export type RosterCache = Record<string, GuildRoster>
const blankRoster = (): GuildRoster => ({
  canTrackPresence: false, presenceComplete: false, membershipComplete: false,
  initial: [], status: {}, updates: {},
})
export function applyRosterSignal(cache: RosterCache, { accountId, name, data }: Signal): RosterCache {
  if (name === 'READY' || (name === 'CONNECTION' && ['failed', 'offline'].includes((data as { state: string }).state))) {
    return Object.fromEntries(Object.entries(cache).filter(([key]) => !key.startsWith(accountId + ':')))
  }
  if (!['GUILD_CREATE', 'GUILD_DELETE', 'GUILD_MEMBER_ADD', 'GUILD_MEMBER_UPDATE', 'GUILD_MEMBER_REMOVE', 'PRESENCE_UPDATE'].includes(name)) return cache
  const event = data as Partial<Snapshot & Member> & { id?: string; guild_id?: string; status?: Presence }
  const guildId = event.guild_id || event.id
  if (!guildId) return cache
  const key = accountId + ':' + guildId
  if (name === 'GUILD_DELETE') {
    const next = { ...cache }
    delete next[key]
    return next
  }
  if (name === 'GUILD_CREATE') {
    const initial = event.members || []
    const membershipComplete = !!event.membershipComplete
    const known = membershipComplete ? new Set(initial.map(member => member.user.id)) : undefined
    return { ...cache, [key]: {
      initial, known, membershipComplete, total: event.total, canTrackPresence: !!event.canTrackPresence, presenceComplete: !!event.presenceComplete,
      status: Object.fromEntries((event.presences || []).map(presence => [presence.id, presence.status])), updates: {},
    } }
  }
  const user = event.user
  if (!user?.id) return cache
  const id = user.id
  const previous = cache[key] || blankRoster()
  if (name === 'PRESENCE_UPDATE') {
    if (!event.status || previous.status[id] === event.status) return cache
    return { ...cache, [key]: { ...previous, canTrackPresence: true, status: { ...previous.status, [id]: event.status } } }
  }
  let total = previous.total
  let known = previous.known
  if (name === 'GUILD_MEMBER_ADD' || name === 'GUILD_MEMBER_REMOVE') {
    if (known) {
      known = new Set(known)
      if (name === 'GUILD_MEMBER_ADD') known.add(id)
      else known.delete(id)
      total = known.size
    } else {
      // ADD may repeat for an existing member. Only claim an exact count with a complete baseline.
      total = undefined
    }
  }
  const member = previous.updates[id]
  const update = name === 'GUILD_MEMBER_REMOVE' ? null : { ...member, ...event, user: { ...member?.user, ...user } }
  return { ...cache, [key]: {
    ...previous, total, known, updates: { ...previous.updates, [id]: update },
  } }
}

export function mergeRosterMembers(loaded: Member[], roster: GuildRoster | undefined, query: string, fallback: boolean): Member[] {
  if (!roster) return loaded
  const members = new Map((fallback ? [...roster.initial, ...loaded] : loaded).map(member => [member.user.id, member]))
  for (const [id, update] of Object.entries(roster.updates)) {
    if (!update) { members.delete(id); continue }
    const previous = members.get(id)
    if (!previous && (!update.roles || !update.user?.username)) continue
    const member = { ...previous, ...update, user: { ...previous?.user, ...update.user } } as Member
    if (!query || [memberName(member), member.user.username].some(name => name.toLowerCase().startsWith(query.toLowerCase()))) {
      members.set(id, member)
    } else members.delete(id)
  }
  return [...members.values()]
}

export type RosterRow = { member: Member; color?: number; status?: Presence }
export type RosterGroup = { key: string; label: string; rows: RosterRow[] }
export function groupRoster(members: Member[], roles: Role[], guildId?: string, roster?: GuildRoster): RosterGroup[] {
  const ranked = roles.filter(role => role.id !== guildId && role.name !== '@everyone').sort(compareRoles)
  const hoisted = ranked.filter(role => role.hoist)
  const groups = new Map(hoisted.map(role => [role.id, { key: role.id, label: role.name, rows: [] as RosterRow[] }]))
  const online: RosterGroup = { key: 'online', label: 'Online', rows: [] }
  const offline: RosterGroup = { key: 'offline', label: 'Offline', rows: [] }
  const ungrouped: RosterGroup = { key: 'members', label: 'Members', rows: [] }
  for (const member of new Map(members.map(item => [item.user.id, item])).values()) {
    const assigned = new Set(member.roles)
    const role = hoisted.find(item => assigned.has(item.id))
    const status = roster?.status[member.user.id] ?? (roster?.presenceComplete ? 'offline' : undefined)
    const row = { member, color: roleColor(ranked.filter(item => assigned.has(item.id))), status }
    const group = status === 'offline' ? offline : role ? groups.get(role.id) : status ? online : ungrouped
    group?.rows.push(row)
  }
  const collator = new Intl.Collator(undefined, { sensitivity: 'base' })
  return [...groups.values(), online, ungrouped, offline].filter(group => group.rows.length).map(group => {
    group.rows.sort((a, b) => collator.compare(memberName(a.member), memberName(b.member)) || a.member.user.id.localeCompare(b.member.user.id))
    return group
  })
}

export function applyRoleSignal(roles: Role[], signal: Signal): Role[] {
  const value = signal.data as { role?: Role; role_id?: string }
  if (signal.name === 'GUILD_ROLE_DELETE') return roles.filter(role => role.id !== value.role_id)
  if (value.role && ['GUILD_ROLE_CREATE', 'GUILD_ROLE_UPDATE'].includes(signal.name)) {
    return [...roles.filter(role => role.id !== value.role?.id), value.role].sort(compareRoles)
  }
  return roles
}
