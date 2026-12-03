import { ChevronRight, CirclePlus, Download, GripVertical, Layers3, Paperclip, Redo2, Send, Smile, Trash2, Undo2, Upload } from 'lucide-react'
import { createContext, useContext, useId, useRef, useState } from 'react'
import { errorText } from './api'
import { Components, Embeds, Emoji } from './Content'
import { EmojiPicker } from './EmojiPicker'
import { emojiMarkup, type DiscordEmoji } from './emojiFormat'
import { hasPermission, validId } from './messages'
import { childTypes, componentOf, editComponent, getComponent, initialEmbed, names, template, templates, validateStudio } from './studioModel'
import type { Path, StudioPayload } from './studioModel'
import type { Channel, Component, Embed } from './types'
import { channelName, isChat } from './types'
import { IconButton } from './ui'

const draftKey = 'botcord-studio'
const defaultDoc = () => template('Release')
const StudioEmojiPermissions = createContext<string | undefined>(undefined)
function storedDraft(): StudioPayload {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey) || 'null')
    return saved && (Array.isArray(saved.embeds) || Array.isArray(saved.components)) ? saved : defaultDoc()
  } catch { return defaultDoc() }
}
type Props = {
  channels: Channel[]; channelId: string; demo: boolean; notify: (message: string) => void
  save: (channel: string, data: Record<string, unknown>, files: File[], edit?: string) => Promise<void>
  load?: (channel: string, id: string) => Promise<StudioPayload>
  webhook?: (data: Record<string, unknown>, files: File[]) => Promise<void>
}
export function Studio({ channels, channelId, demo, notify, save, load, webhook }: Props) {
  const [doc, setDoc] = useState(storedDraft)
  const [undo, setUndo] = useState<StudioPayload[]>([])
  const [redo, setRedo] = useState<StudioPayload[]>([])
  const [selection, select] = useState<Path>([0])
  const [addedType, setAddedType] = useState('')
  const [mode, setMode] = useState<'visual' | 'json'>('visual')
  const [raw, setRaw] = useState('')
  const [problem, setProblem] = useState('')
  const [target, setTarget] = useState(channelId)
  const [editId, setEditId] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [webhookMode, setWebhookMode] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const importRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef<HTMLInputElement>(null)
  const embeds = !doc.components
  const items = doc.components || []
  const selected = getComponent(items, selection)
  const types = childTypes(selected?.type)
  const writeable = channels.filter(channel => isChat(channel) && (channel.type === 1 || hasPermission(channel.permissions, [10, 11, 12].includes(channel.type) ? 38 : 11)))
  const effective = writeable.some(channel => channel.id === target) ? target : writeable[0]?.id || ''
  const errors = validateStudio(doc, files.map(file => file.name), !!editId.trim())
  const preview = validateStudio(doc, [], true).length === 0
  function show(next: StudioPayload) {
    setDoc(next)
    setRaw(JSON.stringify(next, null, 2))
    setProblem('')
    try { localStorage.setItem(draftKey, JSON.stringify(next)) } catch { /* Continue editing in memory. */ }
  }
  function change(next: StudioPayload) {
    setUndo(previous => [...previous.slice(-49), doc])
    setRedo([])
    show(next)
  }
  function history(back: boolean) {
    const stack = back ? undo : redo
    const previous = stack.at(-1)
    if (!previous) return
    if (back) { setUndo(stack.slice(0, -1)); setRedo(current => [...current, doc]) }
    else { setRedo(stack.slice(0, -1)); setUndo(current => [...current, doc]) }
    show(previous)
  }
  function parse(text: string) {
    try {
      const parsed = JSON.parse(text) as StudioPayload
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || (!Array.isArray(parsed.embeds) && !Array.isArray(parsed.components))) throw new Error('Provide an object with a components or embeds array.')
      if (parsed.components) parsed.flags = (parsed.flags || 0) | 32768
      change(parsed)
    } catch (reason) { setProblem(errorText(reason)) }
    setRaw(text)
  }
  function patch(changeComponent: (component: Component) => Component | undefined) {
    change({ ...doc, components: editComponent(items, selection, changeComponent) })
  }
  function add() {
    const type = Number(addedType) || types[0]
    if (!types.includes(type)) return
    const component = componentOf(type)
    if (selected) {
      patch(parent => ({ ...parent, components: [...(Array.isArray(parent.components) ? parent.components : []), component] }))
      select([...selection, selected.components?.length || 0])
    } else {
      change({ ...doc, components: [...items, component] })
      select([items.length])
    }
    setAddedType('')
  }
  function move(from: Path, to: Path) {
    if (!Array.isArray(from) || !from.length || typeof from.at(-1) !== 'number' || typeof to.at(-1) !== 'number') return
    const parent = from.slice(0, -1)
    if (JSON.stringify(parent) !== JSON.stringify(to.slice(0, -1))) { notify('Drag to reorder components within the same parent.'); return }
    const source = Number(from.at(-1))
    const destination = Number(to.at(-1))
    function reorder(list: Component[]) {
      const copy = list.slice()
      const [moved] = copy.splice(source, 1)
      if (moved) copy.splice(destination, 0, moved)
      return copy
    }
    change({ ...doc, components: parent.length ? editComponent(items, parent, component => ({ ...component, components: reorder(component.components || []) })) : reorder(items) })
    select(to)
  }
  function exportDoc() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'botcord-message.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  async function send() {
    setShowErrors(true)
    if (errors.length || problem || (!effective && !webhookMode)) return
    if (editId && !validId(editId.trim())) { notify('Enter a valid message ID to edit.'); return }
    if (editId && files.length) { notify('Clear new files before editing an existing message.'); return }
    setBusy(true)
    try {
      if (webhookMode && webhook) await webhook(doc, files)
      else await save(effective, doc, files, editId.trim() || undefined)
      notify(editId ? 'Message updated' : demo ? 'Sent to the demo channel' : 'Message sent to Discord')
    } catch (reason) { notify(errorText(reason)) } finally { setBusy(false) }
  }
  async function loadMessage() {
    if (!load || !validId(editId.trim()) || !effective) { notify('Select a channel and enter a valid message ID.'); return }
    setBusy(true)
    try { change(await load(effective, editId.trim())); select([0]); notify('Message loaded') }
    catch (reason) { notify(errorText(reason)) } finally { setBusy(false) }
  }
  return <StudioEmojiPermissions.Provider value={writeable.find(channel => channel.id === effective)?.permissions}><section className="tool-pane studio">
    <header className="tool-header"><Layers3 size={21} /><div><h1>Components Studio</h1><p>Build and preview messages. Interactive controls run through the bot’s own handlers.</p></div></header>
    <div className="studio-toolbar">
      <div className="segmented"><button aria-pressed={!embeds} onClick={() => { if (embeds) change(defaultDoc()) }}>Components V2</button><button aria-pressed={embeds} onClick={() => { if (!embeds) change({ embeds: [initialEmbed] }) }}>Embeds</button></div>
      <select className="field" aria-label="Message template" value="" onChange={event => { if (event.target.value) { change(template(event.target.value)); select([0]) } }}><option value="">Templates</option>{Object.keys(templates).map(name => <option key={name}>{name}</option>)}</select>
      <span className="status-spacer" />
      <IconButton label="Undo" disabled={!undo.length} onClick={() => history(true)}><Undo2 size={17} /></IconButton>
      <IconButton label="Redo" disabled={!redo.length} onClick={() => history(false)}><Redo2 size={17} /></IconButton>
      <IconButton label="Import JSON" onClick={() => importRef.current?.click()}><Upload size={17} /></IconButton>
      <IconButton label="Export JSON" onClick={exportDoc}><Download size={17} /></IconButton>
      <input hidden ref={importRef} type="file" accept=".json,application/json" onChange={event => {
        const file = event.target.files?.[0]
        if (file && file.size <= 250_000) void file.text().then(text => { setMode('json'); parse(text) }).catch(reason => notify(errorText(reason)))
        else if (file) notify('Choose a JSON file smaller than 250 KB.')
        event.target.value = ''
      }} />
    </div>
    <div className="studio-grid">
      <div className="studio-editor">
        <div className="tool-tabs segmented"><button aria-pressed={mode === 'visual'} onClick={() => setMode('visual')}>Visual</button><button aria-pressed={mode === 'json'} onClick={() => { setRaw(JSON.stringify(doc, null, 2)); setMode('json') }}>JSON</button></div>
        {mode === 'json' ? <textarea className="field json-editor" aria-label="Message JSON" spellCheck={false} value={raw} onChange={event => parse(event.target.value)} />
          : embeds ? <div className="stack studio-properties">{doc.embeds?.map((embed, index) => {
            if (!embed || typeof embed !== 'object') return <p key={index} className="error">Correct this embed in the JSON editor.</p>
            const edit = (value: Embed) => change({ embeds: (doc.embeds || []).map((item, i) => i === index ? value : item) })
            return <div key={index} className="stack embed-edit"><div className="row-between"><strong>Embed {index + 1}</strong><IconButton label="Remove embed" onClick={() => change({ embeds: doc.embeds?.filter((_, i) => i !== index) })}><Trash2 size={16} /></IconButton></div>
              <Field name="Title" value={embed.title} change={title => edit({ ...embed, title })} />
              <Field name="Description" value={embed.description} change={description => edit({ ...embed, description })} multiline emoji />
              <Field name="Footer" value={embed.footer?.text} change={text => edit({ ...embed, footer: { text } })} />
              {(Array.isArray(embed.fields) ? embed.fields : []).map((field, fieldIndex) => {
                if (!field || typeof field !== 'object') return <p key={fieldIndex} className="error">Correct this field in the JSON editor.</p>
                const update = (value: typeof field) => edit({ ...embed, fields: embed.fields?.map((row, i) => i === fieldIndex ? value : row) })
                return <div key={fieldIndex} className="stack embed-edit"><div className="row-between"><strong>Field {fieldIndex + 1}</strong>
                  <IconButton label="Remove embed field" onClick={() => edit({ ...embed, fields: embed.fields?.filter((_, i) => i !== fieldIndex) })}><Trash2 size={16} /></IconButton></div>
                  <Field name="Field name" value={field.name} change={name => update({ ...field, name })} emoji />
                  <Field name="Field value" value={field.value} change={value => update({ ...field, value })} multiline emoji />
                  <label className="check"><input type="checkbox" checked={!!field.inline} onChange={event => update({ ...field, inline: event.target.checked })} /> Inline field</label>
                </div>
              })}
              <button type="button" className="secondary-button" disabled={(embed.fields?.length || 0) >= 25}
                onClick={() => edit({ ...embed, fields: [...(Array.isArray(embed.fields) ? embed.fields : []), { name: 'Field', value: 'Value' }] })}><CirclePlus size={14} /> Add field</button>
            </div>
          })}<button className="secondary-button" disabled={(doc.embeds?.length || 0) >= 10} onClick={() => change({ embeds: [...(doc.embeds || []), initialEmbed] })}><CirclePlus size={15} />Add embed</button></div>
            : <div className="structure">
              <button className={`tree-row ${!selection.length ? 'selected' : ''}`} onClick={() => { select([]); setAddedType('') }}><Layers3 size={15} />Message</button>
              <Tree items={items} selection={selection} choose={path => { select(path); setAddedType('') }} move={move} />
              {!!types.length && <div className="tree-add"><select className="field" aria-label="Component type" value={addedType || types[0]} onChange={event => setAddedType(event.target.value)}>{types.map(type => <option key={type} value={type}>{names[type]}</option>)}</select><IconButton label="Add component" onClick={add}><CirclePlus size={19} /></IconButton></div>}
              {selected && <div className="studio-properties stack"><div className="row-between"><strong>{names[selected.type] || 'Component'}</strong>
                <IconButton label="Remove component" onClick={() => { patch(() => undefined); select(selection.slice(0, -1)) }}><Trash2 size={16} /></IconButton></div>
                <Properties component={selected} change={component => patch(() => component)} />
              </div>}
            </div>}
        {problem && <p className="error studio-error">{problem}</p>}
      </div>
      <div className="studio-preview"><h2>Message preview</h2>{preview ? (embeds ? <Embeds embeds={doc.embeds || []} /> : <Components components={items} />) : <p className="muted">Resolve validation errors to preview this message.</p>}
        {(showErrors || !preview) && !!errors.length && <ul className="studio-errors error">{errors.map(error => <li key={error}>{error}</li>)}</ul>}
      </div>
    </div>
    <div className="studio-toolbar studio-delivery">
      {webhook && <label className="check"><input type="checkbox" checked={webhookMode} onChange={event => { setWebhookMode(event.target.checked); setEditId('') }} /> Webhook</label>}
      {!webhookMode && <><select className="field" aria-label="Destination channel" value={effective} onChange={event => setTarget(event.target.value)}><option value="" disabled>Choose channel</option>{writeable.map(channel => <option value={channel.id} key={channel.id}>{channelName(channel)}</option>)}</select>
        {!demo && <input className="field" aria-label="Edit message ID" placeholder="Message ID to edit" value={editId} onChange={event => setEditId(event.target.value)} />}
        {load && editId && <button className="secondary-button" onClick={() => void loadMessage()} disabled={busy}>Load</button>}</>}
      <IconButton label="Attach files" onClick={() => filesRef.current?.click()}><Paperclip size={17} /></IconButton>
      <input hidden ref={filesRef} type="file" multiple onChange={event => { setFiles(Array.from(event.target.files || []).slice(0, 10)); event.target.value = '' }} />
      {!!files.length && <button className="secondary-button" title={files.map(file => file.name).join(', ')} onClick={() => setFiles([])}>Clear {files.length} files</button>}
      <span className="status-spacer" /><button className="primary-button" disabled={busy || (!effective && !webhookMode)} onClick={() => void send()}><Send size={15} />{editId ? 'Save edit' : 'Send message'}</button>
    </div>
  </section></StudioEmojiPermissions.Provider>
}

function Tree({ items, selection, choose, move, prefix = [] }: {
  items: Component[]; selection: Path; choose: (path: Path) => void; move: (from: Path, to: Path) => void; prefix?: Path
}) {
  if (prefix.length > 5) return null
  return <>{items.map((component, index) => {
    if (!component || typeof component !== 'object') return null
    const path = [...prefix, index]
    return <div key={index}>
      <button className={`tree-row ${JSON.stringify(path) === JSON.stringify(selection) ? 'selected' : ''}`} style={{ paddingInlineStart: 8 + prefix.length * 17 }} draggable
        onClick={() => choose(path)} onDragStart={event => { event.dataTransfer.setData('application/x-botcord-path', JSON.stringify(path)); event.dataTransfer.effectAllowed = 'move' }}
        onDragOver={event => { if (event.dataTransfer.types.includes('application/x-botcord-path')) event.preventDefault() }}
        onDrop={event => { event.preventDefault(); try { move(JSON.parse(event.dataTransfer.getData('application/x-botcord-path')), path) } catch { /* Ignore foreign drag data. */ } }}>
        <GripVertical size={14} />{names[component.type] || `Type ${component.type}`}<ChevronRight size={13} />
      </button>
      {Array.isArray(component.components) && <Tree items={component.components} selection={selection} choose={choose} move={move} prefix={path} />}
      {component.accessory && <button className={`tree-row ${JSON.stringify([...path, 'accessory']) === JSON.stringify(selection) ? 'selected' : ''}`} style={{ paddingInlineStart: 25 + prefix.length * 17 }} onClick={() => choose([...path, 'accessory'])}>Accessory · {names[component.accessory.type]}</button>}
    </div>
  })}</>
}
function Field({ name, value, change, multiline, emoji }: { name: string; value?: string; change: (value: string) => void; multiline?: boolean; emoji?: boolean }) {
  const permissions = useContext(StudioEmojiPermissions)
  const id = useId()
  const input = useRef<HTMLInputElement | HTMLTextAreaElement>(null)
  const [range, setRange] = useState<[number, number]>()
  return <div className="stack">
    <div className="row-between"><label htmlFor={id}>{name}</label>
      {emoji && <IconButton label={`Choose emoji for ${name.toLowerCase()}`} onClick={() => setRange([
        input.current?.selectionStart ?? value?.length ?? 0, input.current?.selectionEnd ?? value?.length ?? 0,
      ])}><Smile size={16} /></IconButton>}
    </div>
    {multiline ? <textarea id={id} ref={node => { input.current = node }} className="field" value={value || ''} onChange={event => change(event.target.value)} />
      : <input id={id} ref={node => { input.current = node }} className="field" value={value || ''} onChange={event => change(event.target.value)} />}
    {range && <EmojiPicker permissions={permissions} onClose={() => setRange(undefined)} onPick={selection => {
      const current = value || ''
      const markup = emojiMarkup(selection)
      change(current.slice(0, range[0]) + markup + current.slice(range[1]))
      const next = range[0] + markup.length
      requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(next, next) })
    }} />}
  </div>
}
function ButtonEmoji({ value, change }: { value?: DiscordEmoji; change: (emoji?: DiscordEmoji) => void }) {
  const permissions = useContext(StudioEmojiPermissions)
  const [open, setOpen] = useState(false)
  return <div className="row-between"><span>Emoji {value && <Emoji emoji={value} />}</span>
    <span><IconButton label="Choose button emoji" onClick={() => setOpen(true)}><Smile size={16} /></IconButton>
      {value && <IconButton label="Remove button emoji" onClick={() => change(undefined)}><Trash2 size={15} /></IconButton>}</span>
    {open && <EmojiPicker permissions={permissions} onPick={change} onClose={() => setOpen(false)} />}
  </div>
}
const hex = (color?: number) => `#${(typeof color === 'number' ? color & 0xffffff : 0xd3ef84).toString(16).padStart(6, '0')}`
function Properties({ component, change }: { component: Component; change: (component: Component) => void }) {
  if (component.type === 10) return <Field name="Markdown" value={component.content} change={content => change({ ...component, content })} multiline emoji />
  if (component.type === 17) return <label>Accent color <input type="color" value={hex(component.accent_color)} onChange={event => change({ ...component, accent_color: parseInt(event.target.value.slice(1), 16) })} /></label>
  if (component.type === 14) return <><label className="check"><input type="checkbox" checked={component.divider !== false} onChange={event => change({ ...component, divider: event.target.checked })} /> Show divider</label><label>Spacing<select className="field" value={Number(component.spacing || 1)} onChange={event => change({ ...component, spacing: Number(event.target.value) })}><option value={1}>Small</option><option value={2}>Large</option></select></label></>
  if (component.type === 2) {
    const style = Number(component.style)
    return <>
      <label>Style<select className="field" value={style} onChange={event => {
        const next = Number(event.target.value)
        const { url, custom_id, sku_id, ...rest } = component
        if (next === 5) change({ ...rest, style: next, url: url || 'https://example.com' })
        else if (next === 6) change({ type: 2, style: next, sku_id: sku_id || '' })
        else change({ ...rest, style: next, custom_id: custom_id || `botcord_${crypto.randomUUID().slice(0, 8)}` })
      }}>{['Primary', 'Secondary', 'Success', 'Danger', 'Link', 'Premium'].map((name, index) => <option key={name} value={index + 1}>{name}</option>)}</select></label>
      {style !== 6 && <><Field name="Label" value={component.label} change={label => change({ ...component, label })} />
        <ButtonEmoji value={component.emoji as DiscordEmoji | undefined} change={emoji => change({ ...component, emoji: emoji?.id ? emoji : emoji?.name ? { name: emoji.name } : undefined })} /></>}
      {style === 5 ? <Field name="HTTPS URL" value={String(component.url || '')} change={url => change({ ...component, url })} />
        : style === 6 ? <Field name="SKU ID" value={String(component.sku_id || '')} change={sku_id => change({ ...component, sku_id })} />
          : <Field name="Custom ID" value={String(component.custom_id || '')} change={custom_id => change({ ...component, custom_id })} />}
    </>
  }
  if ([3, 5, 6, 7, 8].includes(component.type)) return <><Field name="Custom ID" value={String(component.custom_id || '')} change={custom_id => change({ ...component, custom_id })} />
    <Field name="Placeholder" value={component.placeholder} change={placeholder => change({ ...component, placeholder })} />
    {component.type === 3 && <Field name="Options (one label per line)" multiline value={(Array.isArray(component.options) ? component.options : []).map(option => option?.label || '').join('\n')} change={value => change({ ...component, options: value.split('\n').map((label, index) => ({ label, value: String(index + 1) })) })} />}</>
  if (component.type === 9) return <label>Accessory<select className="field" value={component.accessory?.type || 0} onChange={event => change({ ...component, accessory: componentOf(Number(event.target.value)) })}><option value={0} disabled>Choose accessory</option><option value={2}>Button</option><option value={11}>Thumbnail</option></select></label>
  if (component.type === 11) return <><Field name="Media URL" value={component.media?.url} change={url => change({ ...component, media: { url } })} /><Field name="Description" value={component.description} change={description => change({ ...component, description })} /></>
  if (component.type === 12) return <Field name="Media URLs (one per line)" value={(Array.isArray(component.items) ? component.items : []).map(item => item?.media?.url || '').join('\n')} change={urls => change({ ...component, items: urls.split('\n').map(url => ({ media: { url } })) })} multiline />
  if (component.type === 13) return <Field name="Attachment URL" value={component.file?.url} change={url => change({ ...component, file: { url } })} />
  return null
}
