import type { Message } from './types'

export function mergeMessages(current: Message[], updates: Message[], limit = 600) {
  const byId = new Map(current.map(message => [message.id, message]))
  for (const message of updates) byId.set(message.id, { ...byId.get(message.id), ...message })
  return [...byId.values()].sort((a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id)).slice(-limit)
}
export const hasPermission = (bits: string | undefined, index: number) => {
  if (!bits) return false
  const value = BigInt(bits)
  return !!((value & 8n) || (value & (1n << BigInt(index))))
}
export const validId = (id: string) => /^[1-9]\d{0,19}$/.test(id) && BigInt(id) <= (1n << 64n) - 1n
export function snowflakeDate(id: string) {
  if (!validId(id)) return null
  return new Date(Number((BigInt(id) >> 22n) + 1420070400000n))
}
export function messageLink(message: Message, guild?: string) {
  return `https://discord.com/channels/${guild || message.guild_id || '@me'}/${message.channel_id}/${message.id}`
}
