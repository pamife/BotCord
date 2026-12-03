import { Search, Star } from 'lucide-react'
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { Emoji } from './Content'
import { emojiCategories, findEmojis, withSkinTone, type EmojiChoice } from './emojiCatalog'
import type { DiscordEmoji } from './emojiFormat'
import { useEmojiCatalog } from './useEmojiCatalog'
import { IconButton, Modal } from './ui'

type EmojiPreferences = {
  recent: string[]; favorites: string[]; tone: number
  recordEmoji: (id: string) => void; toggleFavorite: (id: string) => void; setTone: (tone: number) => void
}
export const useEmojiPreferences = create<EmojiPreferences>()(persist(set => ({
  recent: [], favorites: [], tone: 0,
  recordEmoji: id => set(current => ({ recent: [id, ...current.recent.filter(item => item !== id)].slice(0, 40) })),
  toggleFavorite: id => set(current => ({
    favorites: current.favorites.includes(id) ? current.favorites.filter(item => item !== id) : [id, ...current.favorites],
  })),
  setTone: tone => set({ tone }),
}), { name: 'botcord-emoji-preferences' }))

const tones = ['Default tone', 'Light', 'Medium-light', 'Medium', 'Medium-dark', 'Dark']
const categoryOptions = emojiCategories.map((name, index) => ({ id: 'unicode:' + index, name }))

export function EmojiPicker({ permissions, onPick, onClose, title = 'Choose an emoji' }: {
  permissions?: string; onPick: (emoji: DiscordEmoji) => void; onClose: () => void; title?: string
}) {
  const { items, categories, pending, failed } = useEmojiCatalog(true, permissions)
  const { recent, favorites, tone, recordEmoji, toggleFavorite, setTone } = useEmojiPreferences()
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState(() => recent.length ? 'recent' : 'unicode:0')
  const [active, setActive] = useState('')
  const grid = useRef<HTMLDivElement>(null)
  const byKey = useMemo(() => new Map(items.map(item => [item.key, item])), [items])
  const shortcuts = group === 'recent' ? recent : group === 'favorites' ? favorites : undefined
  const filtered = search.trim() ? findEmojis(items, search) : shortcuts
    ? shortcuts.flatMap(id => { const item = byKey.get(id); return item ? [item] : [] })
    : items.filter(item => item.category === group)
  const visible = search.trim() ? filtered.slice(0, 240) : filtered
  const focused = visible.find(item => item.key === active) || visible[0]

  function select(item: EmojiChoice) {
    recordEmoji(item.key)
    onPick(withSkinTone(item, tone))
    onClose()
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>, index: number) {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const columns = grid.current ? getComputedStyle(grid.current).gridTemplateColumns.split(' ').length : 1
    const steps: Record<string, number> = { ArrowDown: columns, ArrowUp: -columns, ArrowLeft: -1, ArrowRight: 1 }
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1
      : Math.max(0, Math.min(visible.length - 1, index + steps[event.key]))
    grid.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus()
  }

  return <Modal title={title} description="Browse Unicode and available Discord server emoji." onClose={onClose} wide>
    <div className="emoji-controls">
      <label className="emoji-search"><Search size={15} /><input className="field" placeholder="Search emojis" aria-label="Search emojis"
        value={search} onChange={event => { setSearch(event.target.value); setActive('') }}
        onKeyDown={event => { if (event.key === 'ArrowDown' && visible.length) { event.preventDefault(); grid.current?.querySelector('button')?.focus() } }} /></label>
      <select className="field" aria-label="Skin tone" value={tone} onChange={event => setTone(Number(event.target.value))}>
        {tones.map((label, index) => <option key={label} value={index}>{label}</option>)}
      </select>
    </div>
    <div className="emoji-groups">
      <button type="button" className="secondary-button" aria-pressed={!search && group === 'recent'} onClick={() => { setGroup('recent'); setSearch('') }}>Recent</button>
      <button type="button" className="secondary-button" aria-pressed={!search && group === 'favorites'} onClick={() => { setGroup('favorites'); setSearch('') }}>Favorites</button>
      <select className="field" aria-label="Emoji category" value={shortcuts ? '' : group} onChange={event => { setGroup(event.target.value); setSearch(''); setActive('') }}>
        <option value="" disabled>Category or server</option>
        <optgroup label="Unicode">{categoryOptions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>
        {!!categories.length && <optgroup label="Discord servers">{categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}
      </select>
    </div>
    <div className="emoji-grid" ref={grid} onKeyDown={event => {
      const index = Number((event.target as HTMLElement).closest('button')?.dataset.index)
      if (Number.isFinite(index)) navigate(event, index)
    }} aria-label="Emoji results">
      {visible.map((item, index) => {
        const label = item.label + (item.emoji.animated ? ', animated' : '')
        return <button key={item.key} type="button" aria-label={label} title={label} data-index={index} tabIndex={item.key === focused?.key ? 0 : -1}
          onClick={() => select(item)} onFocus={() => setActive(item.key)} onMouseEnter={() => setActive(item.key)}
          onContextMenu={event => { event.preventDefault(); toggleFavorite(item.key) }}>
          <Emoji emoji={withSkinTone(item, tone)} />
        </button>
      })}
    </div>
    {(!visible.length || pending || failed) && <p className="muted small-text">{pending ? 'Loading the emoji catalog…' : failed ? 'Some emoji catalogs could not be loaded.' : 'No emoji found.'}</p>}
    {search.trim() && filtered.length > visible.length && <p className="muted small-text">Showing {visible.length} matches. Refine your search to see others.</p>}
    {focused && <div className="emoji-picker-footer"><span><Emoji emoji={withSkinTone(focused, tone)} /> {focused.label}</span>
      <IconButton label={favorites.includes(focused.key) ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={favorites.includes(focused.key)}
        onClick={() => toggleFavorite(focused.key)}><Star size={16} fill={favorites.includes(focused.key) ? 'currentColor' : 'none'} /></IconButton>
    </div>}
  </Modal>
}
