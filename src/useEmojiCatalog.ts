import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { api } from './api'
import { externalEmojisAllowed, loadUnicodeEmojis, type EmojiChoice } from './emojiCatalog'
import type { DiscordEmoji } from './emojiFormat'
import type { Guild, Signal } from './types'

type Scope = { accountId: string; guildId?: string; guilds: Guild[]; revisions: Record<string, number> }
export const EmojiScope = createContext<Scope>({ accountId: '', guilds: [], revisions: {} })

export function emojiRevisionKey(signal: Signal) {
  const data = signal.data as { guild_id?: string; user?: { id: string } } | undefined
  if (signal.name === 'READY') return signal.accountId + ':*'
  if (data?.guild_id && (signal.name === 'GUILD_EMOJIS_UPDATE' || signal.name === 'GUILD_ROLE_DELETE' ||
    signal.name === 'GUILD_MEMBER_UPDATE' && data.user?.id === signal.accountId)) return signal.accountId + ':' + data.guild_id
}

const cache = new Map<string, { revision: string; expires: number; promise: Promise<DiscordEmoji[]> }>()
const fiveMinutes = 300_000
function guildEmojis(accountId: string, guild: string, revision: string) {
  const key = accountId + ':' + guild
  const cached = cache.get(key)
  if (cached?.revision === revision && cached.expires > Date.now()) return cached.promise
  const promise = api.guildEmojis(accountId, guild).catch(reason => {
    if (cache.get(key)?.promise === promise) cache.delete(key)
    throw reason
  })
  cache.set(key, { revision, expires: Date.now() + fiveMinutes, promise })
  return promise
}
export function useEmojiCatalog(active: boolean, permissions?: string) {
  const { accountId, guildId, guilds, revisions } = useContext(EmojiScope)
  const [unicode, setUnicode] = useState<EmojiChoice[]>([])
  const [unicodeFailed, setUnicodeFailed] = useState(false)
  const [loaded, setLoaded] = useState<Record<string, { revision: string; emojis: DiscordEmoji[] }>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const accessible = useMemo(() => accountId ? guilds.filter(guild => guild.id === guildId || externalEmojisAllowed(guildId, permissions))
    .sort((a, b) => Number(b.id === guildId) - Number(a.id === guildId)) : [], [accountId, guildId, guilds, permissions])
  const scope = useMemo(() => accessible.map(guild => ({
    guild, key: accountId + ':' + guild.id, revision: (revisions[accountId + ':*'] || 0) + '/' + (revisions[accountId + ':' + guild.id] || 0),
  })), [accessible, accountId, revisions])

  useEffect(() => {
    if (!active) return
    let current = true
    void loadUnicodeEmojis().then(items => { if (current) setUnicode(items) }).catch(() => { if (current) setUnicodeFailed(true) })
    return () => { current = false }
  }, [active])
  useEffect(() => {
    if (!active || !scope.length) return
    let stopped = false
    let next = 0
    async function worker() {
      while (!stopped && next < scope.length) {
        const { guild, key, revision } = scope[next++]
        try {
          const emojis = await guildEmojis(accountId, guild.id, revision)
          if (!stopped) {
            setLoaded(current => ({ ...current, [key]: { revision, emojis } }))
            setErrors(current => {
              if (!current[key]) return current
              const updated = { ...current }
              delete updated[key]
              return updated
            })
          }
        } catch { if (!stopped) setErrors(current => ({ ...current, [key]: revision })) }
      }
    }
    for (let workerIndex = 0; workerIndex < Math.min(3, scope.length); workerIndex++) void worker()
    return () => { stopped = true }
  }, [accountId, active, scope])

  const categories = scope.map(({ guild }) => ({ id: 'guild:' + guild.id, name: guild.name }))
  const custom = scope.flatMap(({ guild, key, revision }) => loaded[key]?.revision === revision ? loaded[key].emojis
    .filter(emoji => emoji.id && emoji.name && emoji.available !== false)
    .map((emoji): EmojiChoice => ({
      key: 'd:' + emoji.id, label: emoji.name || 'Custom emoji', aliases: [guild.name], category: 'guild:' + guild.id, emoji,
    })) : [])
  const pending = scope.filter(({ key, revision }) => loaded[key]?.revision !== revision && errors[key] !== revision).length
  const failed = scope.some(({ key, revision }) => errors[key] === revision)
  return { items: [...custom, ...unicode], categories, pending: pending > 0 || !unicode.length && !unicodeFailed, failed: failed || unicodeFailed }
}
