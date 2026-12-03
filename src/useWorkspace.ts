import { useEffect, useRef, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import { api, desktop, encodeFiles, errorText, localAttachments, rpc } from './api'
import { beacon, demoAccount, demoChannels, demoDm, demoGuilds, demoMembers, demoMessages, demoRoles } from './demo'
import { mergeMessages as merge } from './messages'
import { applyRoleSignal, applyRosterSignal, memberName, mergeRosterMembers, type RosterCache } from './rosterModel'
import { emojiRevisionKey } from './useEmojiCatalog'
import { usePreferences } from './store'
import { isChat } from './types'
import type { Account, Channel, ChannelSet, Connection, Guild, Member, Message, Signal } from './types'

const offline: Connection = { state: 'offline' }
const firstGuild = demoGuilds[0].id
const firstChannel = demoChannels[1].id
const demoCollection = { [firstChannel]: demoMessages }
const historySize = 50
const mergeMessages = (previous: Message[], updates: Message[]) => merge(previous, updates, usePreferences.getState().historyLimit)
let demoSequence = 0n
const demoId = () => String(((BigInt(Date.now()) - 1420070400000n) << 22n) | (demoSequence++ & 0x3fffffn))

export function useWorkspace(notify: (message: string) => void, nativeEnabled: boolean) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountId, setAccountId] = useState('')
  const [guildId, setGuildId] = useState(firstGuild)
  const [channelId, setChannelId] = useState(firstChannel)
  const [guilds, setGuilds] = useState<Guild[]>([])
  const [channelSet, setChannelSet] = useState<ChannelSet>()
  const [dms, setDms] = useState<Channel[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [memberError, setMemberError] = useState('')
  const [moreMembers, setMoreMembers] = useState(false)
  const [pagingMembers, setPagingMembers] = useState(false)
  const [query, setQuery] = useState('')
  const [messageMap, setMessageMap] = useState<Record<string, Message[]>>({})
  const [demoMap, setDemoMap] = useState(demoCollection)
  const [pins, setPins] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [messageError, setMessageError] = useState('')
  const [more, setMore] = useState(false)
  const [older, setOlder] = useState(false)
  const [focusId, setFocusId] = useState<string>()
  const [connections, setConnections] = useState<Record<string, Connection>>({})
  const [events, setEvents] = useState<Signal[]>([])
  const [refresh, setRefresh] = useState(0)
  const [workspaceRefresh, setWorkspaceRefresh] = useState(0)
  const [rosters, setRosters] = useState<RosterCache>({})
  const [emojiRevisions, setEmojiRevisions] = useState<Record<string, number>>({})
  const pending = useRef<Signal[]>([])
  const generation = useRef(0)
  const memberSequence = useRef(0)
  const demo = !accountId
  const account = demo ? demoAccount : accounts.find(item => item.id === accountId)
  const connection = demo ? { state: 'online' as const } : connections[accountId] || offline
  const selectedGuilds = demo ? demoGuilds : guilds
  const channels = demo ? guildId === '@me' ? [demoDm] : guildId === firstGuild ? demoChannels : demoChannels.slice(1, 2).map(item => ({ ...item, id: guildId + '1', parent_id: null, topic: null }))
    : guildId === '@me' ? dms : channelSet?.guild.id === guildId ? channelSet.channels : []
  const channel = channels.find(item => item.id === channelId)
  const key = `${accountId}:${channelId}`
  const messages = (demo ? demoMap[channelId] : messageMap[key]) || []
  const roles = demo ? demoRoles : channelSet?.roles || []
  const memberRoster = rosters[`${accountId}:${guildId}`]
  const fallbackMembers = members.length ? members : !query.trim() && channelSet?.self?.user ? [channelSet.self] : []
  const visibleMembers = demo ? demoMembers.filter(member => memberName(member).toLowerCase().includes(query.toLowerCase()))
    : mergeRosterMembers(fallbackMembers, memberRoster, query.trim(), !query.trim() && !!memberError)

  useEffect(() => {
    if (!nativeEnabled || !desktop) return
    let cancelled = false
    void api.accounts().then(value => { if (!cancelled) setAccounts(value) }, reason => { if (!cancelled) notify(errorText(reason)) })
    const listener = listen<Signal>('botcord-signal', ({ payload }) => {
      pending.current.push(payload)
      if (pending.current.length > 5000) pending.current.shift()
    })
    return () => { cancelled = true; void listener.then(unlisten => unlisten()).catch(() => undefined) }
  }, [nativeEnabled, notify])

  useEffect(() => {
    if (!nativeEnabled || !desktop) return
    const timer = setInterval(() => {
      const batch = pending.current.splice(0)
      if (!batch.length) return
      const { diagnostics, messageToasts } = usePreferences.getState()
      if (diagnostics) setEvents(previous => [...previous, ...batch.filter(event => event.name === 'GATEWAY' || event.name === 'REST')].slice(-350))
      else setEvents(previous => previous.length ? [] : previous)
      setRosters(current => batch.reduce(applyRosterSignal, current))
      const emojiUpdates = batch.flatMap(signal => emojiRevisionKey(signal) || [])
      if (emojiUpdates.length) setEmojiRevisions(previous => {
        const next = { ...previous }
        for (const key of emojiUpdates) next[key] = (next[key] || 0) + 1
        return next
      })
      for (const signal of batch) {
        const { name, data, accountId: id } = signal
        if (name === 'CONNECTION') { setConnections(current => ({ ...current, [id]: data as Connection })); continue }
        if (id !== accountId) continue
        if (name === 'READY' || name === 'RESUMED' || /^GUILD_(CREATE|DELETE|UPDATE)$/.test(name)) {
          setRefresh(value => value + 1)
        }
        if (/^(CHANNEL|THREAD)_(CREATE|DELETE|UPDATE)$/.test(name)) setWorkspaceRefresh(value => value + 1)
        if (/^GUILD_ROLE_(CREATE|DELETE|UPDATE)$/.test(name)) {
          const event = data as { guild_id: string }
          setChannelSet(current => current?.guild.id === event.guild_id ? { ...current, roles: applyRoleSignal(current.roles, signal) } : current)
          if (event.guild_id === guildId) setWorkspaceRefresh(value => value + 1)
        }
        if (name === 'CHANNEL_CREATE' && (data as Channel).type === 1) {
          const dm = data as Channel
          setDms(current => current.some(item => item.id === dm.id) ? current : [...current, dm])
        }
        if (name === 'MESSAGE_CREATE' || name === 'MESSAGE_UPDATE') {
          const message = data as Message
          const messageKey = `${id}:${message.channel_id}`
          if (message.channel_id === channelId) setMessageMap(current => ({ ...current, [messageKey]: mergeMessages(current[messageKey] || [], message.author || current[messageKey]?.some(item => item.id === message.id) ? [message] : []) }))
          if (name === 'MESSAGE_CREATE') {
            setChannelSet(current => current && ({ ...current, channels: current.channels.map(item => item.id === message.channel_id ? { ...item, last_message_id: message.id } : item) }))
            if (message.channel_id === channelId) usePreferences.getState().set({ read: { ...usePreferences.getState().read, [messageKey]: message.id } })
            if (messageToasts && message.channel_id !== channelId && message.author.id !== accountId) notify(`New Discord message from ${message.author.username}`)
          }
        }
        if (name === 'MESSAGE_DELETE' || name === 'MESSAGE_DELETE_BULK') {
          const event = data as { id?: string; ids?: string[]; channel_id: string }
          const messageKey = `${id}:${event.channel_id}`
          const deleted = new Set(event.ids || [event.id])
          setMessageMap(current => ({ ...current, [messageKey]: (current[messageKey] || []).filter(message => !deleted.has(message.id)) }))
        }
        if (name.startsWith('MESSAGE_REACTION_')) {
          const reaction = data as { channel_id: string; message_id: string }
          if (reaction.channel_id === channelId) void api.messageExact(id, channelId, reaction.message_id).then(updated => {
            const messageKey = `${id}:${channelId}`
            if (updated && generation.current === effectGeneration) setMessageMap(current => ({ ...current, [messageKey]: mergeMessages(current[messageKey] || [], [updated]) }))
          }).catch(() => undefined)
        }
      }
    }, 100)
    const effectGeneration = generation.current
    return () => clearInterval(timer)
  }, [accountId, channelId, guildId, nativeEnabled, notify])

  useEffect(() => {
    if (!accountId) return
    let current = true
    void api.guilds(accountId).then(value => {
      if (!current) return
      setGuilds(value)
      setGuildId(selected => selected === '@me' || value.some(guild => guild.id === selected) ? selected : value[0]?.id || '@me')
    }).catch(reason => { if (current) notify(errorText(reason)) })
    return () => { current = false }
  }, [accountId, refresh, notify])

  useEffect(() => {
    if (!accountId || !guildId) return
    let current = true
    if (guildId === '@me') {
      void api.dms(accountId).then(value => { if (current) { setDms(value); setChannelId(selected => selected || value[0]?.id || '') } }).catch(reason => { if (current) notify(errorText(reason)) })
    } else {
      void api.guild(accountId, guildId).then(value => {
        if (!current) return
        setChannelSet(value)
        setChannelId(selected => value.channels.some(item => item.id === selected) ? selected : value.channels.find(isChat)?.id || '')
      }).catch(reason => { if (current) notify(errorText(reason)) })
    }
    return () => { current = false }
  }, [accountId, guildId, refresh, workspaceRefresh, notify])

  useEffect(() => {
    if (!accountId || !guildId || guildId === '@me') return
    let current = true
    memberSequence.current++
    setPagingMembers(false)
    setMoreMembers(false)
    const timer = setTimeout(() => {
      void api.members(accountId, guildId, query.trim()).then(value => {
        if (current) { setMembers(value); setMemberError(''); setMoreMembers(!query.trim() && value.length === 50) }
      }).catch(reason => {
        if (!current) return
        setMembers([])
        setMemberError(!query.trim() && (reason as { status?: number } | null)?.status === 403
          ? 'Discord limits the full member list. Search by name, or enable Server Members Intent in the Developer Portal and reconnect.'
          : errorText(reason))
      })
    }, query ? 300 : 0)
    return () => { current = false; clearTimeout(timer) }
  }, [accountId, guildId, query])

  async function loadMoreMembers() {
    const after = members.at(-1)?.user.id
    if (!accountId || !moreMembers || pagingMembers || !after || query.trim()) return
    const sequence = memberSequence.current
    setPagingMembers(true)
    try {
      const page = await api.members(accountId, guildId, undefined, after)
      if (sequence !== memberSequence.current) return
      setMembers(current => [...new Map([...current, ...page].map(member => [member.user.id, member])).values()])
      setMoreMembers(page.length === 50)
    } catch (reason) { if (sequence === memberSequence.current) notify(errorText(reason)) }
    finally { if (sequence === memberSequence.current) setPagingMembers(false) }
  }

  const readChannel = !!channel && isChat(channel)
  useEffect(() => {
    if (!accountId || !channelId || !readChannel) return
    let active = true
    void api.messages(accountId, channelId).then(value => {
      if (!active) return
      setMessageMap(current => ({ [key]: mergeMessages(value, current[key] || []) }))
      setMore(value.length === historySize)
      if (value[0]?.id) usePreferences.getState().set({ read: { ...usePreferences.getState().read, [key]: value[0].id } })
    }).catch(reason => { if (active) setMessageError(errorText(reason)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [accountId, channelId, readChannel, key])

  function navigateChannel(id: string) {
    if (id === channelId) return
    generation.current++
    setMessageError('')
    setOlder(false)
    setMore(false)
    setFocusId(undefined)
    setLoading(!!accountId && isChat(channels.find(item => item.id === id)))
    setChannelId(id)
    const preferences = usePreferences.getState()
    const recentId = `${accountId}:${id}`
    preferences.set({ recent: [recentId, ...preferences.recent.filter(item => item !== recentId)].slice(0, 20) })
  }
  function navigateGuild(id: string) {
    if (id === guildId) return
    generation.current++
    memberSequence.current++
    setChannelSet(undefined)
    setMembers([])
    setMoreMembers(false)
    setQuery('')
    setMessageError('')
    setFocusId(undefined)
    setMore(false)
    setOlder(false)
    setLoading(!demo)
    setGuildId(id)
    setChannelId(demo ? id === '@me' ? demoDm.id : id === firstGuild ? firstChannel : id + '1' : '')
  }
  function activate(id: string) {
    generation.current++
    memberSequence.current++
    setAccountId(id)
    setGuildId(id ? '' : firstGuild)
    setChannelId(id ? '' : firstChannel)
    setGuilds([])
    setChannelSet(undefined)
    setDms([])
    setMembers([])
    setMoreMembers(false)
    setMemberError('')
    setMessageMap({})
    setLoading(!!id)
    setOlder(false)
    setMore(false)
    setMessageError('')
    setFocusId(undefined)
    setQuery('')
  }
  async function connect(id: string) {
    setConnections(current => current[id]?.state === 'online' ? current : { ...current, [id]: { state: 'connecting' } })
    try {
      await api.connect(id)
    } catch (reason) {
      const detail = errorText(reason)
      setConnections(current => ({ ...current, [id]: { state: 'failed', detail } }))
      notify(detail)
    }
  }
  async function addAccount() {
    const saved = await api.addAccount()
    setAccounts(previous => [...previous.filter(item => item.id !== saved.id), saved])
    activate(saved.id)
    await connect(saved.id)
  }
  async function disconnect(id: string) {
    await api.disconnect(id)
    setConnections(current => ({ ...current, [id]: offline }))
  }
  async function removeAccount(id: string) {
    await api.remove(id)
    setAccounts(previous => previous.filter(item => item.id !== id))
    if (accountId === id) activate('')
  }
  async function changeIntent(id: string, enabled: boolean) {
    const updated = await api.setIntent(id, enabled)
    setAccounts(previous => previous.map(item => item.id === id ? updated : item))
  }
  function updateMessage(message: Message) {
    if (demo) setDemoMap(current => ({ ...current, [channelId]: mergeMessages(current[channelId] || [], [message]) }))
    else setMessageMap(current => ({ ...current, [key]: mergeMessages(current[key] || [], [message]) }))
  }
  async function send(content: string, files: File[], reply?: Message, editing?: Message, massMentions?: boolean) {
    const version = generation.current
    const attachments = await encodeFiles(files)
    const payload = { content, ...(reply && { message_reference: { message_id: reply.id, fail_if_not_exists: true } }) }
    try {
      const message = demo
        ? { id: editing?.id || demoId(), author: beacon, channel_id: channelId,
          content, timestamp: editing?.timestamp || new Date().toISOString(), edited_timestamp: editing ? new Date().toISOString() : undefined,
          attachments: localAttachments(attachments), message_reference: reply && { message_id: reply.id }, referenced_message: reply }
        : editing ? await api.edit(accountId, channelId, editing.id, payload) : await api.send(accountId, channelId, payload, attachments, massMentions)
      if (version === generation.current) updateMessage(message)
    } catch (reason) { throw new Error(errorText(reason)) }
  }
  async function loadOlder() {
    if (demo || older || !messages.length) return
    const version = generation.current
    setOlder(true)
    try {
      const value = await api.messages(accountId, channelId, messages[0].id)
      if (version !== generation.current) return
      setMore(value.length === historySize && messages.length + value.length < usePreferences.getState().historyLimit)
      setMessageMap(current => ({ ...current, [key]: mergeMessages(value, current[key] || []) }))
    } catch (reason) { if (version === generation.current) notify(errorText(reason)) }
    finally { if (version === generation.current) setOlder(false) }
  }
  async function react(message: Message, emoji: string, remove: boolean) {
    try {
      if (demo) {
        const existing = message.reactions || []
        const match = existing.find(item => item.emoji.name === emoji)
        const reactions = match ? existing.map(item => item !== match ? item : { ...item, me: !remove, count: item.count + (remove ? -1 : item.me ? 0 : 1) }).filter(item => item.count > 0) : [...existing, { emoji: { name: emoji }, me: true, count: 1 }]
        updateMessage({ ...message, reactions })
      } else {
        const version = generation.current
        await api.react(accountId, channelId, message.id, emoji, remove)
        const updated = await api.messageExact(accountId, channelId, message.id)
        if (updated && version === generation.current) updateMessage(updated)
      }
    } catch (reason) { notify(errorText(reason)) }
  }
  async function deleteMessage(message: Message) {
    if (demo) setDemoMap(current => ({ ...current, [channelId]: (current[channelId] || []).filter(item => item.id !== message.id) }))
    else {
      await api.removeMessage(accountId, channelId, message.id)
      setMessageMap(current => ({ ...current, [key]: (current[key] || []).filter(item => item.id !== message.id) }))
    }
  }
  async function jump(id: string) {
    try {
      if (!messages.some(message => message.id === id) && !demo) {
        const version = generation.current
        const result = await api.message(accountId, channelId, id)
        if (version !== generation.current) return
        setMessageMap({ [key]: mergeMessages([], result) })
        setMore(result.length >= historySize)
      }
      setFocusId(id)
    } catch (reason) { notify(errorText(reason)) }
  }
  async function pin(message: Message, remove = false) {
    if (demo) setPins(current => remove ? current.filter(id => id !== message.id) : [...new Set([...current, message.id])])
    else await rpc(accountId, remove ? 'unpin' : 'pin', { channelId, messageId: message.id })
  }
  async function getPins() {
    return demo ? messages.filter(message => pins.includes(message.id)) : api.pins(accountId, channelId)
  }
  async function openDm(id: string) {
    const dm = await api.openDm(accountId, id)
    navigateGuild('@me')
    setDms(current => [...current.filter(item => item.id !== dm.id), dm])
    setChannelId(dm.id)
  }
  async function archive() {
    if (demo) return []
    const version = generation.current
    const result = await rpc<Channel[]>(accountId, 'archive', { channelId })
    if (version !== generation.current) return []
    const parent = channels.find(item => item.id === channelId)
    setChannelSet(current => current && ({ ...current, channels: [
      ...current.channels.filter(item => !result.some(thread => thread.id === item.id)),
      ...result.map(thread => ({ ...thread, permissions: parent?.permissions })),
    ] }))
    return result
  }
  async function sendStudio(targetId: string, payload: Record<string, unknown>, files: File[], editId?: string) {
    const attachments = await encodeFiles(files)
    if (demo) {
      const message = {
        ...payload, id: editId || demoId(), author: beacon,
        channel_id: targetId, content: '', timestamp: new Date().toISOString(), attachments: localAttachments(attachments),
      } as Message
      setDemoMap(current => ({ ...current, [targetId]: mergeMessages(current[targetId] || [], [message]) }))
    } else if (editId) await api.edit(accountId, targetId, editId, payload)
    else await api.send(accountId, targetId, payload, attachments)
  }
  return {
    accounts, account, accountId, demo, connection, connections, guildId, guilds: selectedGuilds, channelId, channels, channel,
    guild: selectedGuilds.find(item => item.id === guildId), members: visibleMembers, roles, memberError, query, setQuery, moreMembers: !demo && moreMembers,
    memberRoster, memberTotal: demo ? demoMembers.length : memberRoster?.total, emojiRevisions,
    pagingMembers, loadMoreMembers,
    messages, messageError, key, loading, older, more, focusId, events, channelSet,
    activate, connect, disconnect, addAccount, removeAccount, changeIntent, navigateGuild, navigateChannel, send, sendStudio,
    loadOlder, react, deleteMessage, jump, pin, getPins, openDm, archive,
  }
}
