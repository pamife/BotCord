import { describe, expect, it } from 'vitest'
import { demoMessages } from './demo'
import { hasPermission, mergeMessages, snowflakeDate, validId } from './messages'

describe('Discord values', () => {
  it('deduplicates messages without losing snowflake precision', () => {
    const [first, second] = demoMessages
    expect(mergeMessages([second, first], [{ ...first, content: 'edited' }]).map(m => m.content)).toEqual(['edited', second.content])
  })
  it('recognizes administrator and individual permission bits', () => {
    expect(hasPermission('8', 40)).toBe(true)
    expect(hasPermission('1024', 10)).toBe(true)
    expect(hasPermission('1024', 11)).toBe(false)
  })
  it('decodes snowflakes and rejects out of range values', () => {
    expect(snowflakeDate('175928847299117063')?.toISOString()).toBe('2016-04-30T11:18:25.796Z')
    expect(validId('18446744073709551616')).toBe(false)
  })
})
