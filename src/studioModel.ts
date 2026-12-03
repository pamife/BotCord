import type { Component, Embed } from './types'

export type StudioPayload = { components?: Component[]; embeds?: Embed[]; flags?: number }
export const names: Record<number, string> = { 1: 'Action Row', 2: 'Button', 3: 'String Select', 5: 'User Select', 6: 'Role Select', 7: 'Mentionable Select', 8: 'Channel Select', 9: 'Section', 10: 'Text Display', 11: 'Thumbnail', 12: 'Media Gallery', 13: 'File', 14: 'Separator', 17: 'Container' }
const root = [1, 9, 10, 12, 13, 14, 17]
const selectTypes = [3, 5, 6, 7, 8]
export const childTypes = (type?: number) => type === undefined ? root : type === 17 ? root.filter(child => child !== 17) : type === 9 ? [10] : type === 1 ? [2, ...selectTypes] : []
export function componentOf(type: number): Component {
  const component = { type }
  const actionId = () => `botcord_${crypto.randomUUID().slice(0, 8)}`
  switch (type) {
    case 1: return { ...component, components: [componentOf(2)] }
    case 2: return { ...component, label: 'Open resources', style: 5, url: 'https://example.com' }
    case 3: return { ...component, custom_id: actionId(), placeholder: 'Choose an option', options: [{ label: 'First option', value: 'first' }] }
    case 5: case 6: case 7: case 8: return { ...component, custom_id: actionId(), placeholder: 'Choose an option' }
    case 9: return { ...component, components: [componentOf(10)], accessory: componentOf(2) }
    case 10: return { ...component, content: 'Write your message here.' }
    case 11: return { ...component, media: { url: 'attachment://thumbnail.png' } }
    case 12: return { ...component, items: [{ media: { url: 'attachment://image.png' } }] }
    case 13: return { ...component, file: { url: 'attachment://document.pdf' } }
    case 14: return { ...component, divider: true, spacing: 1 }
    case 17: return { ...component, accent_color: 0xd3ef84, components: [componentOf(10)] }
    default: return component
  }
}
export const templates: Record<string, [string, string, string]> = {
  Announcement: ['Team announcement', 'Share the update, who it affects, and what happens next.', 'Read more'],
  Changelog: ['What changed', '**Added**\n- Describe a new feature.\n\n**Fixed**\n- Describe a resolved issue.', 'Full changelog'],
  Giveaway: ['Community giveaway', 'Describe the prize, eligibility, and closing date.', 'Terms and details'],
  Staff: ['Staff handoff', 'List current priorities, owners, and pending decisions.', 'Staff resources'],
  Application: ['Applications are open', 'Describe the role, requirements, and submission deadline.', 'Application form'],
  Release: ['Staging release ready', 'The latest build passed all checks and is ready for review.', 'View release'],
}
export function template(name: string): StudioPayload {
  const [title, body, label] = templates[name]
  return { flags: 32768, components: [{ type: 17, accent_color: 0xd3ef84, components: [
    { type: 10, content: `### ${title}\n${body}` }, componentOf(14),
    { type: 1, components: [{ ...componentOf(2), label }] },
  ] }] }
}
export function validateStudio(payload: StudioPayload, files: string[] = [], editing = false) {
  const errors: string[] = []
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return ['The document must be a JSON object.']
  const components = payload.components
  if (components !== undefined) {
    if (!Array.isArray(components) || !components.length) return ['Add at least one component.']
    if (payload.embeds?.length) errors.push('Components V2 messages cannot include embeds.')
    let count = 0
    const customIds = new Set<string>()
    const validMedia = (url: unknown) => typeof url === 'string' && (url.startsWith('attachment://') ? editing || files.includes(url.slice(13)) : /^https:\/\//.test(url))
    const visit = (items: Component[], allowed: number[], depth: number) => {
      if (depth > 4) { errors.push('Component nesting is too deep.'); return }
      for (const component of items) {
        count++
        if (!component || typeof component !== 'object' || !allowed.includes(component.type)) { errors.push('A component is in an unsupported position.'); continue }
        const label = names[component.type]
        if (typeof component.custom_id === 'string') {
          if (!component.custom_id || component.custom_id.length > 100 || customIds.has(component.custom_id)) errors.push('Custom IDs must be unique and 1–100 characters.')
          customIds.add(component.custom_id)
        }
        const children = component.components
        if ([1, 9, 17].includes(component.type)) {
          const max = component.type === 17 ? 10 : component.type === 9 ? 3 : 5
          if (!Array.isArray(children) || !children.length || children.length > max) errors.push(`${label} requires 1–${max} children.`)
          else {
            if (component.type === 1 && children.some(child => child?.type !== 2) && children.length !== 1) errors.push('An Action Row holds up to five buttons or one select menu.')
            visit(children, childTypes(component.type), depth + 1)
          }
        }
        if (component.type === 9) {
          if (!component.accessory) errors.push('Sections require a button or thumbnail accessory.')
          else visit([component.accessory], [2, 11], depth + 1)
        }
        if (component.type === 10 && (typeof component.content !== 'string' || !component.content.trim() || component.content.length > 4000)) errors.push('Text Displays require 1–4,000 characters.')
        if (component.type === 2) {
          if (typeof component.label === 'string' && component.label.length > 80) errors.push('Button labels are limited to 80 characters.')
          if (!component.label && !component.emoji && component.style !== 6) errors.push('Buttons need a label or emoji.')
          if (component.style === 5 && (typeof component.url !== 'string' || !/^https:\/\//.test(component.url) || component.custom_id !== undefined)) errors.push('Link buttons need an HTTPS URL and no custom ID.')
          if ([1, 2, 3, 4].includes(Number(component.style)) && !component.custom_id) errors.push('Interactive buttons need a custom ID.')
          if (component.style === 6 && typeof component.sku_id !== 'string') errors.push('Premium buttons need a SKU ID.')
          if (![1, 2, 3, 4, 5, 6].includes(Number(component.style))) errors.push('Select a supported button style.')
        }
        if (selectTypes.includes(component.type)) {
          if (!component.custom_id) errors.push('Select menus need a custom ID.')
          if (component.type === 3 && (!Array.isArray(component.options) || !component.options.length || component.options.length > 25 ||
            component.options.some(option => !option || typeof option.label !== 'string' || !option.label.length || option.label.length > 100 || typeof option.value !== 'string' || !option.value.length || option.value.length > 100))) errors.push('String Select needs 1–25 valid options.')
        }
        if (component.type === 11 && !validMedia(component.media?.url)) errors.push('Thumbnails need an HTTPS image or a matching attachment.')
        if (component.type === 12 && (!Array.isArray(component.items) || !component.items.length || component.items.length > 10 || component.items.some(item => !validMedia(item?.media?.url)))) errors.push('Media Gallery needs 1–10 HTTPS items or matching attachments.')
        if (component.type === 13 && (typeof component.file?.url !== 'string' || !component.file.url.startsWith('attachment://') || !validMedia(component.file.url))) errors.push('File components require a matching attachment.')
      }
    }
    visit(components, root, 0)
    if (count > 40) errors.push('Discord allows at most 40 components per message, including nested components.')
  } else {
    if (!Array.isArray(payload.embeds) || !payload.embeds.length || payload.embeds.length > 10) errors.push('Add 1–10 embeds.')
    let total = 0
    for (const embed of Array.isArray(payload.embeds) ? payload.embeds : []) {
      if (!embed || typeof embed !== 'object') { errors.push('Each embed must be an object.'); continue }
      const fields = Array.isArray(embed.fields) ? embed.fields : []
      const valid = (value: string | undefined, max: number) => {
        if (value === undefined) return true
        if (typeof value !== 'string') return false
        total += value.length
        return value.length <= max
      }
      if (!valid(embed.title, 256) || !valid(embed.description, 4096) || !valid(embed.footer?.text, 2048) || fields.length > 25 ||
        fields.some(field => !field || !valid(field.name, 256) || !valid(field.value, 1024) || !field.name || !field.value)) errors.push('An embed field exceeds the Discord limits.')
      if (!embed.title && !embed.description && !fields.length && !embed.footer?.text) errors.push('Each embed needs a title, description, field, or footer.')
    }
    if (total > 6000) errors.push('Embed text is limited to 6,000 characters across all embeds.')
  }
  return [...new Set(errors)]
}
export type Path = (number | 'accessory')[]
export function getComponent(items: Component[], path: Path): Component | undefined {
  const [index, ...rest] = path
  const head = typeof index === 'number' ? items[index] : undefined
  if (!head || !rest.length) return head
  return rest[0] === 'accessory' ? head.accessory : getComponent(Array.isArray(head.components) ? head.components : [], rest)
}
export function editComponent(items: Component[], path: Path, change: (component: Component) => Component | undefined): Component[] {
  const [index, ...rest] = path
  if (typeof index !== 'number' || !items[index]) return items
  const copy = items.slice()
  const component = copy[index]
  if (!rest.length) {
    const next = change(component)
    if (next) copy[index] = next
    else copy.splice(index, 1)
  } else if (rest[0] === 'accessory' && component.accessory) {
    copy[index] = { ...component, accessory: change(component.accessory) }
  } else copy[index] = { ...component, components: editComponent(Array.isArray(component.components) ? component.components : [], rest, change) }
  return copy
}
export const initialEmbed: Embed = { title: 'Release notes', description: 'Describe the changes in this release.', color: 0xd3ef84 }
