import { create } from 'zustand'
import { persist } from 'zustand/middleware'

type Preferences = {
  theme: 'dark' | 'light' | 'oled'; accent: string; density: 'comfortable' | 'compact'
  roster: boolean; channelPanel: boolean; favorites: string[]; recent: string[]
  checkUpdates: boolean
  diagnostics: boolean; messageToasts: boolean; historyLimit: 300 | 600 | 1200
  drafts: Record<string, string>; read: Record<string, string>; channelWidth: number; rosterWidth: number
  set: (value: Partial<Omit<Preferences, 'set'>>) => void
}
export const usePreferences = create<Preferences>()(persist(set => ({
  theme: 'dark', accent: '#d3ef84', density: 'comfortable', roster: true, channelPanel: true, checkUpdates: true,
  diagnostics: true, messageToasts: false, historyLimit: 600,
  favorites: [], recent: [], drafts: {}, read: {}, channelWidth: 239, rosterWidth: 242,
  set: value => set(value),
}), { name: 'botcord-preferences' }))
