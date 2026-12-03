import { describe, expect, it } from 'vitest'
import { editComponent, template, validateStudio } from './studioModel'
describe('Components V2 documents', () => {
  it('validates the release template and immutable edits', () => {
    const document = template('Release')
    expect(validateStudio(document)).toEqual([])
    const changed = editComponent(document.components!, [0, 0], component => ({ ...component, content: '' }))
    expect(validateStudio({ ...document, components: changed })).toContain('Text Displays require 1–4,000 characters.')
    expect(validateStudio(document)).toEqual([])
  })
  it('rejects nested containers and missing attachments', () => {
    const payload = { components: [{ type: 17, components: [{ type: 17 }, { type: 13, file: { url: 'attachment://notes.txt' } }] }] }
    expect(validateStudio(payload)).toHaveLength(2)
    expect(validateStudio(payload, ['notes.txt'])).toHaveLength(1)
  })
})
