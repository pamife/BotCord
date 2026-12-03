import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Account, Attachment, Channel, ChannelSet, Guild, Member, Message } from './types'
import type { DiscordEmoji } from './emojiFormat'

export const desktop = isTauri()
export type Operation = 'guilds' | 'guild' | 'guild_emojis' | 'dms' | 'messages' | 'message' | 'message_exact' | 'send' | 'edit' | 'delete' | 'react' | 'pins' | 'pin' | 'unpin' | 'member' | 'members' | 'dm' | 'archive'
export const rpc = <T>(accountId: string, operation: Operation, args: Record<string, unknown> = {}) => invoke<T>('discord', { accountId, operation, args })
export const api = {
  accounts: () => invoke<Account[]>('accounts'),
  addAccount: () => invoke<Account>('add_account'),
  remove: (accountId: string) => invoke<void>('remove_account', { accountId }),
  connect: (accountId: string) => invoke<void>('connect_account', { accountId }),
  disconnect: (accountId: string) => invoke<void>('disconnect_account', { accountId }),
  setIntent: (accountId: string, enabled: boolean) => invoke<Account>('set_message_content', { accountId, enabled }),
  guilds: (id: string) => rpc<Guild[]>(id, 'guilds'),
  guild: (id: string, guildId: string) => rpc<ChannelSet>(id, 'guild', { guildId }),
  guildEmojis: (id: string, guildId: string) => rpc<DiscordEmoji[]>(id, 'guild_emojis', { guildId }),
  dms: (id: string) => rpc<Channel[]>(id, 'dms'),
  messages: (id: string, channelId: string, before?: string) => rpc<Message[]>(id, 'messages', { channelId, before }),
  message: (id: string, channelId: string, messageId: string) => rpc<Message[]>(id, 'message', { channelId, messageId }),
  messageExact: (id: string, channelId: string, messageId: string) => rpc<Message>(id, 'message_exact', { channelId, messageId }),
  send: (id: string, channelId: string, payload: Record<string, unknown>, files: PendingFile[], massMentionsConfirmed = false) => rpc<Message>(id, 'send', { channelId, payload, files, massMentionsConfirmed }),
  edit: (id: string, channelId: string, messageId: string, payload: Record<string, unknown>) => rpc<Message>(id, 'edit', { channelId, messageId, payload }),
  removeMessage: (id: string, channelId: string, messageId: string) => rpc<void>(id, 'delete', { channelId, messageId }),
  react: (id: string, channelId: string, messageId: string, emoji: string, remove: boolean) => rpc<void>(id, 'react', { channelId, messageId, emoji, remove }),
  pins: (id: string, channelId: string) => rpc<Message[]>(id, 'pins', { channelId }),
  members: (id: string, guildId: string, query?: string, after?: string) => rpc<Member[]>(id, 'members', { guildId, query, after }),
  member: (id: string, guildId: string, userId: string) => rpc<Member>(id, 'member', { guildId, userId }),
  openDm: (id: string, userId: string) => rpc<Channel>(id, 'dm', { userId }),
  openUrl: (url: string) => invoke<void>('open_url', { url }),
  admin: (accountId: string, args: Record<string, unknown>) => invoke<unknown>('manage_guild', { accountId, args }),
  developer: (accountId: string, request: Record<string, unknown>) => invoke<unknown>('developer_request', { accountId, request }),
  webhook: (accountId: string, payload: Record<string, unknown>, files: PendingFile[]) => invoke<void>('send_webhook', { accountId, payload, files }),
  checkUpdate: () => invoke<{ enabled: boolean; version?: string; notes?: string }>('check_update'),
  installUpdate: (version: string) => invoke<void>('install_update', { version }),
}
export type PendingFile = { name: string; data: string }
export async function encodeFiles(files: File[]): Promise<PendingFile[]> {
  if (files.length > 10 || files.some(file => file.size > 10 * 1024 * 1024)) throw new Error('Choose up to 10 files, each 10 MiB or smaller.')
  if (files.reduce((size, file) => size + file.size, 0) > 20 * 1024 * 1024) throw new Error('The combined upload limit is 20 MiB.')
  return Promise.all(files.map(file => new Promise<PendingFile>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(',')[1] })
    reader.readAsDataURL(file)
  })))
}
export function localAttachments(files: PendingFile[]): Attachment[] {
  return files.map((file, i) => ({ id: String(i), filename: file.name, size: Math.floor(file.data.length * 0.75), url: '' }))
}
export function errorText(error: unknown) {
  if (typeof error === 'object' && error && 'message' in error && typeof error.message === 'string') return error.message
  return typeof error === 'string' ? error : 'The operation could not be completed.'
}
