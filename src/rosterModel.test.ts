import { describe, expect, it } from 'vitest'
import { applyRoleSignal, applyRosterSignal, compareRoles, groupRoster, mergeRosterMembers } from './rosterModel'
import type { Member, Role } from './types'

const role = (id: string, position: number, hoist = false, color = 0, name = id): Role => ({ id, name, position, hoist, color, permissions: '0' })
const member = (id: string, roles: string[], nick?: string): Member => ({ user: { id, username: id }, roles, nick })
const signal = (name: string, data: unknown, accountId = 'bot') => ({ name, data, accountId, time: 0 })

describe('Discord roster', () => {
  it('uses exact snowflakes and Discord priority for roles tied on position', () => {
    expect([role('9007199254740995', 3), role('9007199254740993', 3), role('5', 4)].sort(compareRoles).map(item => item.id))
      .toEqual(['5', '9007199254740993', '9007199254740995'])
  })
  it('groups once under the highest hoisted role, preserves same-name groups, and uses the highest colored role', () => {
    const roles = [role('10', 10, true, 0, '@everyone'), role('12', 5, true, 1, 'Staff'), role('11', 9, false, 2), role('13', 6, true, 3, 'Staff')]
    const ali = member('ali', ['12', '13', '11'], 'Ali')
    const result = groupRoster([member('zed', ['12']), ali, ali, member('other', [])], roles, '10')
    expect(result.map(group => [group.key, group.rows.length])).toEqual([['13', 1], ['12', 1], ['members', 1]])
    expect(result[0].rows[0].color).toBe(2)
  })
  it('keeps unknown presence separate and rebuckets on presence, member and role dispatches', () => {
    const roles = [role('12', 1, true)]
    const ali = member('ali', ['12'])
    let cache = applyRosterSignal({}, signal('GUILD_CREATE', { guild_id: 'g', canTrackPresence: true, members: [ali], total: 1, membershipComplete: true, presences: [] }))
    expect(groupRoster([ali], roles, 'g', cache['bot:g'])[0].key).toBe('12')
    cache = applyRosterSignal(cache, signal('PRESENCE_UPDATE', { guild_id: 'g', user: { id: 'ali' }, status: 'offline' }))
    expect(groupRoster([ali], roles, 'g', cache['bot:g'])[0].key).toBe('offline')
    cache = applyRosterSignal(cache, signal('GUILD_MEMBER_ADD', { ...ali, guild_id: 'g' }))
    expect(cache['bot:g'].total).toBe(1)
    cache = applyRosterSignal(cache, signal('GUILD_MEMBER_UPDATE', { guild_id: 'g', user: { id: 'ali' }, nick: 'New name', roles: [] }))
    expect(mergeRosterMembers([ali], cache['bot:g'], '', false)[0]).toMatchObject({ nick: 'New name', roles: [] })
    expect(applyRoleSignal(roles, signal('GUILD_ROLE_DELETE', { role_id: '12' }))).toEqual([])
    cache = applyRosterSignal(cache, signal('GUILD_MEMBER_REMOVE', { guild_id: 'g', user: { id: 'ali' } }))
    expect(mergeRosterMembers([ali], cache['bot:g'], '', false)).toEqual([])
    expect(cache['bot:g'].total).toBe(0)
    expect(applyRosterSignal(cache, signal('READY', null, 'other'))['bot:g']).toEqual(cache['bot:g'])
    expect(applyRosterSignal(cache, signal('READY', null))['bot:g']).toBeUndefined()
  })
})
