export type DiscordEmoji = { id: string | null; name: string | null; animated?: boolean; available?: boolean; roles?: string[]; managed?: boolean }

export function emojiUrl(id: string, animated?: boolean, size = 48) {
  return /^\d{1,20}$/.test(id)
    ? "https://cdn.discordapp.com/emojis/" + id + ".webp?size=" + size + (animated ? "&animated=true" : "")
    : undefined
}

export function emojiMarkup(emoji: DiscordEmoji) {
  return emoji.id ? "<" + (emoji.animated ? "a" : "") + ":" + (emoji.name || "emoji") + ":" + emoji.id + ">" : emoji.name || ""
}

export function reactionEmoji(emoji: DiscordEmoji) {
  return emoji.id ? (emoji.name || "_") + ":" + emoji.id : emoji.name || ""
}
