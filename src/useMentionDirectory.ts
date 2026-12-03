import { useCallback, useMemo, useRef, useState } from 'react'
import { api } from './api'
import { memberName } from './rosterModel'
import type { Channel, Member, Message, Role } from './types'
import { displayName } from './types'

export function useMentionDirectory(accountId: string, guildId: string | undefined, members: Member[], messages: Message[], roles: Role[], channels: Channel[]) {
  const [resolved, setResolved] = useState<Record<string, string>>({})
  const requested = useRef(new Set<string>())
  const lookupUser = useCallback((id: string) => {
    if (!accountId || !guildId || requested.current.has(id) || requested.current.size >= 50) return
    requested.current.add(id)
    void api.member(accountId, guildId, id).then(member => {
      if (member.user) setResolved(previous => ({ ...previous, [id]: memberName(member) }))
    }).catch(() => undefined)
  }, [accountId, guildId])

  return useMemo(() => {
    const user = { ...resolved }
    const role = Object.fromEntries(roles.map(entry => [entry.id, entry.name]))
    const channel = Object.fromEntries(channels.flatMap(entry => entry.name ? [[entry.id, entry.name]] : []))
    const record = (message: Message) => {
      user[message.author.id] = message.member?.nick || user[message.author.id] || displayName(message.author)
      for (const mention of message.mentions || []) {
        user[mention.id] = mention.member?.nick || user[mention.id] || displayName(mention)
      }
      for (const reference of message.mention_channels || []) channel[reference.id] ||= reference.name
    }
    for (const message of messages) {
      record(message)
      if (message.referenced_message) record(message.referenced_message)
    }
    for (const member of members) user[member.user.id] = memberName(member)
    return { user, role, channel, lookupUser }
  }, [channels, lookupUser, members, messages, resolved, roles])
}
