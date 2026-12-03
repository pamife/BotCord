import { Activity, CircleStop, Copy, Download, Play, RotateCw, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { errorText } from './api'
import { hasPermission, snowflakeDate, validId } from './messages'
import { compareRoles } from './rosterModel'
import type { Channel, ChannelSet, Signal } from './types'
import { IconButton } from './ui'

const tabs = ['Gateway', 'REST', 'Playground', 'Commands', 'Permissions', 'Snowflake'] as const
const permissionNames: [number, string][] = [
  [0, 'Create invites'], [1, 'Kick members'], [2, 'Ban members'], [3, 'Administrator'], [4, 'Manage channels'],
  [5, 'Manage server'], [6, 'Add reactions'], [7, 'View audit log'], [8, 'Priority speaker'], [9, 'Stream'],
  [10, 'View channel'], [11, 'Send messages'], [12, 'Send TTS messages'], [13, 'Manage messages'], [14, 'Embed links'],
  [15, 'Attach files'], [16, 'Read message history'], [17, 'Mention everyone'], [18, 'Use external emojis'], [19, 'View insights'],
  [20, 'Connect to voice'], [21, 'Speak'], [22, 'Mute members'], [23, 'Deafen members'], [24, 'Move members'],
  [25, 'Use voice activity'], [26, 'Change nickname'], [27, 'Manage nicknames'], [28, 'Manage roles'],
  [29, 'Manage webhooks'], [30, 'Manage guild expressions'], [31, 'Use application commands'], [32, 'Request to speak'],
  [33, 'Manage events'], [34, 'Manage threads'], [35, 'Create public threads'], [36, 'Create private threads'],
  [37, 'Use external stickers'], [38, 'Send messages in threads'], [39, 'Use embedded activities'], [40, 'Moderate members'],
  [41, 'View monetization analytics'], [42, 'Use soundboard'], [43, 'Create guild expressions'], [44, 'Create events'],
  [45, 'Use external sounds'], [46, 'Send voice messages'], [48, 'Set voice channel status'], [49, 'Send polls'],
  [50, 'Use external apps'], [51, 'Pin messages'], [52, 'Bypass slow mode'],
]
const playgroundEndpoints = [
  { id: 'bot', label: 'Current bot profile', path: '/users/@me' },
  { id: 'gateway', label: 'Gateway and session quota', path: '/gateway/bot' },
  { id: 'guild', label: 'Server details', path: '/guilds/{guild}' },
  { id: 'channel', label: 'Channel details', path: '/channels/{channel}' },
  { id: 'message', label: 'Message by ID', path: '/channels/{channel}/messages/{message}' },
]
type Props = {
  demo: boolean; events: Signal[]; accountId: string; guildId?: string; channel?: Channel; context?: ChannelSet
  request: (data: Record<string, unknown>) => Promise<unknown>; notify: (message: string) => void
  confirm: (label: string, detail: string, execute: () => Promise<void>) => void
}
type Command = { id: string; name: string; description?: string; type?: number; [key: string]: unknown }

export function Developer(props: Props) {
  const [tab, setTab] = useState<(typeof tabs)[number]>('Gateway')
  return <section className="tool-pane">
    <header className="tool-header"><Activity size={20} /><div><h1>Developer Console</h1><p>Inspect Discord activity, permissions, and application commands.</p></div></header>
    <div className="studio-toolbar segmented" aria-label="Developer tools">{tabs.map(name => <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}</div>
    {(tab === 'Gateway' || tab === 'REST') && <Inspector key={tab} kind={tab} events={props.events.filter(event => event.accountId === props.accountId)} notify={props.notify} />}
    {tab === 'Playground' && <Playground {...props} />}
    {tab === 'Commands' && <Commands {...props} />}
    {tab === 'Permissions' && <Permissions channel={props.channel} context={props.context} />}
    {tab === 'Snowflake' && <Snowflake />}
  </section>
}
function exportJson(filename: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.download = filename
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const eventName = (event: Signal) => {
  const data = event.data as { event?: string; method?: string; endpoint?: string }
  return data.event || [data.method, data.endpoint].filter(Boolean).join(' ')
}
function Inspector({ kind, events, notify }: { kind: 'Gateway' | 'REST'; events: Signal[]; notify: Props['notify'] }) {
  const [snapshot, setSnapshot] = useState<Signal[]>()
  const [selected, setSelected] = useState<Signal>()
  const [filter, setFilter] = useState('')
  const records = (snapshot || events).filter(event => event.name === kind.toUpperCase() && JSON.stringify(event.data).toLowerCase().includes(filter.toLowerCase()))
  return <div className="tool-content inspector">
    <div className="row-between"><input className="field" aria-label="Filter activity" placeholder="Filter events or JSON" value={filter} onChange={event => setFilter(event.target.value)} />
      <IconButton label={snapshot ? 'Resume display' : 'Pause display'} onClick={() => setSnapshot(snapshot ? undefined : events)}>{snapshot ? <Play size={16} /> : <CircleStop size={16} />}</IconButton>
      <IconButton label="Export filtered activity" disabled={!records.length} onClick={() => exportJson(`botcord-${kind.toLowerCase()}.json`, records)}><Download size={16} /></IconButton>
    </div>
    <div className="inspector-grid">
      <div className="event-list">{[...records].reverse().map((event, index) => <button key={`${event.time}-${index}`} className={event === selected ? 'selected' : ''} onClick={() => setSelected(event)}>
        <time>{new Date(event.time).toLocaleTimeString()}</time><span>{eventName(event)}</span>{kind === 'REST' && <strong>{(event.data as { status?: number }).status}</strong>}
      </button>)}{!records.length && <p className="muted">No matching activity in this session.</p>}</div>
      <div className="tool-results"><div className="row-between"><h2>{kind === 'REST' ? 'Request and response metadata' : 'Gateway dispatch metadata'}</h2><IconButton label="Copy selected entry" disabled={!selected} onClick={() => void navigator.clipboard.writeText(JSON.stringify(selected, null, 2)).then(() => notify('Copied to clipboard'), () => notify('Clipboard unavailable'))}><Copy size={15} /></IconButton></div>
        {selected ? <pre>{JSON.stringify(selected, null, 2)}</pre> : <p className="muted">Select an entry. Private content and credentials are excluded from diagnostics.</p>}
      </div>
    </div>
  </div>
}
function Playground({ demo, guildId, channel, request }: Props) {
  const [endpoint, setEndpoint] = useState(playgroundEndpoints[0])
  const [id, setId] = useState('')
  const [body, setBody] = useState<unknown>()
  const [problem, setProblem] = useState('')
  const [loading, setLoading] = useState(false)
  return <div className="tool-content admin-grid">
    <form className="stack" onSubmit={async event => {
      event.preventDefault(); setProblem(''); setLoading(true)
      try { setBody(await request({ action: endpoint.id, guildId, channelId: channel?.id, id })) }
      catch (reason) { setProblem(errorText(reason)) } finally { setLoading(false) }
    }}>
      <label className="stack">Discord endpoint<select className="field" value={endpoint.id} onChange={event => { setEndpoint(playgroundEndpoints.find(item => item.id === event.target.value) || playgroundEndpoints[0]); setBody(undefined); setProblem('') }}>{playgroundEndpoints.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}</select></label>
      <p className="mono muted">GET {endpoint.path}</p>
      {endpoint.id === 'message' && <label className="stack">Message ID<input className="field" value={id} onChange={event => setId(event.target.value.trim())} required /></label>}
      {demo && <p className="muted">Select a live bot account to send requests to Discord.</p>}
      {problem && <p className="error">{problem}</p>}
      <button className="primary-button" disabled={demo || loading || (endpoint.id === 'guild' && !guildId) || (['channel', 'message'].includes(endpoint.id) && !channel) || (endpoint.id === 'message' && !validId(id))}><Play size={15} />{loading ? 'Requesting…' : 'Send request'}</button>
    </form>
    <div className="tool-results"><h2>Response</h2>{body === undefined ? <p className="muted">Send a request to see the response.</p> : <pre>{JSON.stringify(body, null, 2)}</pre>}</div>
  </div>
}
function Commands({ demo, guildId, request, confirm, notify }: Props) {
  const [guildScope, setGuildScope] = useState(false)
  const [selected, setSelected] = useState('')
  const [items, setItems] = useState<Command[]>([])
  const [text, setText] = useState('{"name":"status","description":"Show the current status","type":1}')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const scope = guildScope ? guildId : undefined
  async function refresh() { setItems(await request({ action: 'command_list', guildId: scope }) as Command[]) }
  async function run(task: () => Promise<void>) {
    setProblem(''); setBusy(true)
    try { await task() }
    catch (reason) { setProblem(errorText(reason)) }
    finally { setBusy(false) }
  }
  return <div className="tool-content admin-grid">
    <div className="stack">
      <div className="row-between"><label className="check"><input type="checkbox" checked={guildScope} disabled={!guildId || busy} onChange={event => { setGuildScope(event.target.checked); setSelected(''); setItems([]) }} /> Current server</label>
        <IconButton label="List commands" disabled={demo || busy} onClick={() => void run(refresh)}><RotateCw size={16} /></IconButton></div>
      {demo && <p className="muted">Select a live bot account to list its commands.</p>}
      <div className="event-list">{items.map(command => <button key={command.id} className={command.id === selected ? 'selected' : ''} onClick={() => { setSelected(command.id); setText(JSON.stringify(command, null, 2)) }}><span>{command.name}</span></button>)}</div>
      <button className="secondary-button" disabled={busy} onClick={() => { setSelected(''); setText('{"name":"status","description":"Show the current status","type":1}') }}>New definition</button>
    </div>
    <form className="stack" onSubmit={event => {
      event.preventDefault()
      void run(async () => { await request({ action: selected ? 'command_edit' : 'command_create', id: selected, guildId: scope, payload: JSON.parse(text) }); await refresh(); notify('Command saved') })
    }}>
      <label className="stack">Command definition<textarea className="field json-editor" value={text} onChange={event => setText(event.target.value)} spellCheck={false} /></label>
      {problem && <p className="error">{problem}</p>}
      <div className="account-actions"><button className="primary-button" disabled={demo || busy}>{selected ? 'Save changes' : 'Create command'}</button>
        {selected && <button type="button" className="danger-button" disabled={busy} onClick={() => confirm('Delete command', 'Remove this command from the bot’s selected scope?', () => run(async () => {
          await request({ action: 'command_delete', id: selected, guildId: scope, confirmed: true }); setSelected(''); await refresh()
        }))}>Delete</button>}
        <IconButton label="Import definition" onClick={() => file.current?.click()}><Upload size={15} /></IconButton>
        <IconButton label="Export definition" onClick={() => { try { exportJson('botcord-command.json', JSON.parse(text)) } catch { setProblem('Enter valid JSON before exporting.') } }}><Download size={15} /></IconButton>
      </div>
      <input hidden ref={file} type="file" accept=".json,application/json" onChange={event => {
        const input = event.target.files?.[0]
        if (input && input.size <= 128_000) void input.text().then(value => { setText(value); setSelected(''); setProblem('') }).catch(reason => setProblem(errorText(reason)))
        else if (input) setProblem('Choose a JSON file smaller than 128 KB.')
        event.target.value = ''
      }} />
    </form>
  </div>
}
function Permissions({ channel, context }: { channel?: Channel; context?: ChannelSet }) {
  const [value, setValue] = useState('')
  const bits = channel?.permissions || context?.guildPermissions || '0'
  const selected = /^\d{1,20}$/.test(value) ? BigInt(value) : 0n
  return <div className="tool-content admin-grid">
    <div className="stack"><h2>Effective permissions</h2><p className="muted">{channel?.name || context?.guild.name || 'Select a live channel or server'}</p><code>{bits}</code>
      {context && <>
        <p>Highest role: {[...context.roles].sort(compareRoles).find(role => context.self.roles.includes(role.id))?.name || '@everyone'}</p>
        <p className="muted">Role overwrites apply after @everyone, then member-specific overwrites apply last.</p>
      </>}
      <div className="permissions-list">{permissionNames.map(([index, name]) => <span className={hasPermission(bits, index) ? 'permission-on' : 'muted'} key={index}>{hasPermission(bits, index) ? '✓' : '–'} {name}</span>)}</div>
      {!!channel?.permission_overwrites?.length && <div className="tool-results"><h2>Channel overwrites</h2><pre>{JSON.stringify(channel.permission_overwrites, null, 2)}</pre></div>}
    </div>
    <div className="stack"><h2>Permission integer calculator</h2><input className="field" inputMode="numeric" aria-label="Permission integer" value={value || '0'} onChange={event => setValue(event.target.value)} />
      <div className="permissions-list">{permissionNames.map(([index, name]) => <label key={index} className="check"><input type="checkbox" checked={!!(selected & (1n << BigInt(index)))} onChange={() => setValue(String(selected ^ (1n << BigInt(index))))} />{name}</label>)}</div>
    </div>
  </div>
}
function Snowflake() {
  const [value, setValue] = useState('')
  const date = snowflakeDate(value)
  const bits = date ? BigInt(value) : 0n
  return <div className="tool-content stack snowflake">
    <label className="stack">Discord snowflake<input className="field" inputMode="numeric" value={value} onChange={event => setValue(event.target.value.trim())} placeholder="175928847299117063" /></label>
    {date ? <dl className="shortcut-list"><dt>Timestamp (UTC)</dt><dd>{date.toISOString()}</dd><dt>Worker ID</dt><dd>{String((bits >> 17n) & 31n)}</dd><dt>Process ID</dt><dd>{String((bits >> 12n) & 31n)}</dd><dt>Increment</dt><dd>{String(bits & 4095n)}</dd></dl> : value ? <p className="error">Enter an unsigned Discord snowflake.</p> : null}
  </div>
}
