import type { Account, Channel, Guild, Member, Message, Role, User } from './types'

export const demoAccount: Account = { id: '900000000000000001', username: 'Beacon', applicationId: '900000000000000001', flags: 0, messageContent: true }
export const demoGuilds: Guild[] = [
  { id: '900000000000000010', name: 'Orbital Workshop', description: 'Tools for the people building the next release.' },
  { id: '900000000000000020', name: 'Field Notes' },
  { id: '900000000000000030', name: 'Signal Lab' },
]
export const demoChannels: Channel[] = [
  { id: '900000000000000101', name: 'Workspace', type: 4 },
  { id: '900000000000000102', name: 'general', type: 0, parent_id: '900000000000000101', topic: 'Daily coordination for the Orbital Workshop team.' },
  { id: '900000000000000103', name: 'announcements', type: 5, parent_id: '900000000000000101' },
  { id: '900000000000000104', name: 'release-notes', type: 0, parent_id: '900000000000000101' },
  { id: '900000000000000105', name: 'Operations', type: 4 },
  { id: '900000000000000106', name: 'bot-testing', type: 0, parent_id: '900000000000000105' },
  { id: '900000000000000107', name: 'gateway-events', type: 0, parent_id: '900000000000000105' },
  { id: '900000000000000108', name: 'Triage', type: 15, parent_id: '900000000000000105' },
  { id: '900000000000000109', name: 'Voice', type: 4 },
  { id: '900000000000000110', name: 'Workshop voice', type: 2, parent_id: '900000000000000109' },
].map(channel => ({ ...channel, permissions: '8' }))
export const beacon: User = { ...demoAccount, bot: true }
const alex: User = { id: '900000000000000201', username: 'alex', global_name: 'Alex Chen' }
const nina: User = { id: '900000000000000202', username: 'nina', global_name: 'Nina Park' }
const theo: User = { id: '900000000000000203', username: 'theo', global_name: 'Theo Mills' }
const jordan: User = { id: '900000000000000204', username: 'jordan', global_name: 'Jordan Lee' }
const sam: User = { id: '900000000000000205', username: 'sam', global_name: 'Sam Rivera' }
export const demoRoles: Role[] = [
  { id: 'operator', name: 'Operators', color: 0xa2b4ff, position: 3, permissions: '0', hoist: true },
  { id: 'bot', name: 'Applications', color: 0xd4f477, position: 4, permissions: '8' },
  { id: 'member', name: 'Members', color: 0, position: 1, permissions: '0' },
]
export const demoMembers: Member[] = [
  { user: alex, roles: ['operator'] }, { user: nina, roles: ['operator'] }, { user: beacon, roles: ['bot'] },
  { user: theo, roles: ['member'] }, { user: jordan, roles: ['member'] }, { user: sam, roles: ['member'] },
]
const time = (hours: number, minutes: number) => {
  const date = new Date()
  date.setHours(hours, minutes, 0, 0)
  return date.toISOString()
}
export const demoMessages: Message[] = [
  { author: alex, content: 'Morning! I’ve queued the next build for staging. Can someone give the new release announcement a quick pass?', timestamp: time(9, 41) },
  { author: nina, content: 'I’ll take a look. The preview in **Components Studio** already feels much easier to scan.', timestamp: time(9, 43) },
  { author: beacon, content: '', timestamp: time(9, 44), components: [{ type: 17, accent_color: 0xd4f477, components: [
    { type: 10, content: '### Staging release ready\nThe latest build passed all checks and is ready for review.' },
    { type: 14 },
    { type: 10, content: '**Build**  `v0.8.2-rc.1`　　**Environment**  Staging' },
    { type: 1, components: [{ type: 2, label: 'View release', style: 5, url: 'https://example.com' }] },
  ] }], reactions: [{ count: 3, me: false, emoji: { name: '🚀' } }, { count: 2, me: false, emoji: { name: '👀' } }] },
  { author: theo, content: 'Looks good from here. I checked the attachment permissions and the staging bot can see everything it needs.', timestamp: time(9, 46) },
  { author: nina, content: 'Perfect. I’ll pin this for the next handoff.', timestamp: time(9, 48) },
].map((message, index) => ({ ...message, id: String(900000000000000301n + BigInt(index)), channel_id: demoChannels[1].id, guild_id: demoGuilds[0].id }))
export const demoDm: Channel = { id: '900000000000000401', type: 1, recipients: [alex] }
