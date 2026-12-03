import { Bot, CircleHelp, HardDrive, Keyboard, Palette, Radio, Shield, Wifi } from 'lucide-react'
import { useState } from 'react'
import { usePreferences } from './store'
import type { Connection } from './types'

const sections = [
  { id: 'Appearance', icon: Palette }, { id: 'Bot accounts', icon: Bot }, { id: 'Gateway', icon: Wifi },
  { id: 'Privacy', icon: Shield }, { id: 'Storage', icon: HardDrive }, { id: 'Shortcuts', icon: Keyboard }, { id: 'About', icon: CircleHelp },
]
export function Settings({ onAccounts, connection, onClear, onUpdate }: {
  onAccounts: () => void; connection: Connection; onClear: () => void; onUpdate?: () => void
}) {
  const preferences = usePreferences()
  const [section, setSection] = useState('Appearance')
  return <section className="tool-pane">
    <header className="tool-header"><Palette size={20} /><div><h1>Settings</h1><p>Customize your BotCord workspace.</p></div></header>
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings categories">{sections.map(({ id, icon: Icon }) => <button key={id} className={section === id ? 'selected' : ''} onClick={() => setSection(id)}><Icon size={16} />{id}</button>)}</nav>
      <div className="settings-content">
        <h2>{section}</h2>
        {section === 'Appearance' && <>
          <fieldset><legend>Theme</legend><div className="segmented">{(['dark', 'light', 'oled'] as const).map(theme => <button key={theme} aria-pressed={preferences.theme === theme} onClick={() => preferences.set({ theme })}>{theme === 'oled' ? 'OLED' : theme}</button>)}</div></fieldset>
          <fieldset><legend>Accent color</legend><div className="swatches">{['#d3ef84', '#9dc7ff', '#e4acff', '#ffbc8f', '#72e1c4'].map(accent => <button key={accent} style={{ backgroundColor: accent }} aria-label={`Accent ${accent}`} aria-pressed={preferences.accent === accent} onClick={() => preferences.set({ accent })} />)}<input type="color" aria-label="Custom accent color" value={preferences.accent} onChange={event => preferences.set({ accent: event.target.value })} /></div></fieldset>
          <fieldset><legend>Chat density</legend><div className="segmented">{(['comfortable', 'compact'] as const).map(density => <button key={density} aria-pressed={preferences.density === density} onClick={() => preferences.set({ density })}>{density}</button>)}</div></fieldset>
        </>}
        {section === 'Bot accounts' && <button className="primary-button" onClick={onAccounts}>Manage bot accounts</button>}
        {section === 'Gateway' && <><p><Radio size={16} /> {connection.state}{connection.latency !== undefined ? ` · ${connection.latency} ms` : ''}</p>{connection.detail && <p>{connection.detail}</p>}<p>Each connected bot uses a Discord Gateway session. Connecting alongside an existing bot consumes identify capacity. BotCord does not register interaction handlers.</p></>}
        {section === 'Privacy' && <p>Tokens are stored in Windows Credential Manager. Message history stays in memory. Drafts and read markers are stored in this Windows profile.</p>}
        {section === 'Storage' && <><p>Clear locally saved drafts, favorites, read markers, and recent channels.</p><button className="secondary-button" onClick={onClear}>Clear local data</button></>}
        {section === 'Shortcuts' && <dl className="shortcut-list"><dt>Open command palette</dt><dd><kbd>Ctrl K</kbd></dd><dt>Send message</dt><dd><kbd>Enter</kbd></dd><dt>Insert line break</dt><dd><kbd>Shift Enter</kbd></dd><dt>Close dialog</dt><dd><kbd>Esc</kbd></dd></dl>}
        {section === 'About' && <><p>BotCord {__APP_VERSION__} · Discord bot workspace</p><p>Interface language: English.</p>{onUpdate && <div className="stack">
          <label className="check"><input type="checkbox" checked={preferences.checkUpdates} onChange={event => preferences.set({ checkUpdates: event.target.checked })} /> Check for updates at startup</label>
          <button className="secondary-button" onClick={onUpdate}>Check for updates</button>
        </div>}</>}
      </div>
    </div>
  </section>
}
