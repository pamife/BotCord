export type User = { id: string; username: string; global_name?: string | null; avatar?: string | null; bot?: boolean }
export type Account = { id: string; username: string; avatar?: string | null; applicationId: string; flags: number; messageContent: boolean }
export type Guild = { id: string; name: string; icon?: string | null; banner?: string | null; owner_id?: string; description?: string | null; approximate_member_count?: number }
export type Channel = { id: string; name?: string; type: number; position?: number; guild_id?: string; parent_id?: string | null; topic?: string | null; recipients?: User[]; permissions?: string; last_message_id?: string | null; permission_overwrites?: { id: string; type: number; allow: string; deny: string }[] }
export type Attachment = { id: string; url: string; filename: string; size: number; content_type?: string; description?: string }
type Media = { url: string; proxy_url?: string }
export type Embed = { title?: string; url?: string; description?: string; color?: number; timestamp?: string; image?: Media; thumbnail?: Media;
  author?: { name: string; icon_url?: string; proxy_icon_url?: string; url?: string }; footer?: { text: string }; fields?: { name: string; value: string; inline?: boolean }[] }
export type Component = { type: number; id?: number; content?: string; label?: string; placeholder?: string; description?: string; accent_color?: number; components?: Component[]; accessory?: Component; media?: Media; file?: Media; items?: { media: Media; description?: string; spoiler?: boolean }[]; spoiler?: boolean; [key: string]: unknown }
export type Message = { id: string; channel_id: string; guild_id?: string; author: User; content: string; timestamp: string; flags?: number; edited_timestamp?: string | null; attachments?: Attachment[]; embeds?: Embed[]; components?: Component[]; referenced_message?: Message | null; message_reference?: { message_id: string };
  member?: Omit<Member, 'user'>; mentions?: (User & { member?: Omit<Member, 'user'> })[]; mention_channels?: { id: string; name: string }[];
  reactions?: { count: number; me: boolean; emoji: { id?: string | null; name: string | null; animated?: boolean } }[] }
export type Member = { user: User; nick?: string | null; avatar?: string | null; roles: string[]; joined_at?: string }
export type Presence = 'online' | 'idle' | 'dnd' | 'invisible' | 'offline'
export type Role = { id: string; name: string; color?: number; colors?: { primary_color: number }; position: number; permissions: string; managed?: boolean; hoist?: boolean }
export type Signal = { accountId: string; name: string; time: number; data: unknown }
export type Connection = { state: 'connecting' | 'online' | 'offline' | 'reconnecting' | 'failed'; latency?: number; detail?: string }
export type ChannelSet = { channels: Channel[]; guild: Guild; roles: Role[]; self: Member; guildPermissions: string }

export const channelName = (channel?: Channel) => channel?.name || channel?.recipients?.[0]?.global_name || channel?.recipients?.[0]?.username || 'Direct message'
export const displayName = (user: User) => user.global_name || user.username
export const isChat = (channel?: Channel) => !!channel && [0, 1, 5, 10, 11, 12].includes(channel.type)
export const discordMedia = (url?: string | null) => {
  if (!url) return undefined
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && ['cdn.discordapp.com', 'media.discordapp.net'].includes(parsed.hostname) ? parsed.href : undefined
  } catch { return undefined }
}
