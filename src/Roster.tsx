import { Search, UsersRound } from 'lucide-react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useRef, useState } from 'react'
import type { Member, Role } from './types'
import { Avatar } from './Content'
import { groupRoster, memberName, type GuildRoster } from './rosterModel'

export function Roster({ members, roles, guildId, roster, total, approximate, query, onQuery, onMember, memberError, more, paging, loadMore }: {
  members: Member[]; roles: Role[]; query: string; onQuery: (query: string) => void; onMember: (member: Member) => void; memberError: string
  guildId?: string; roster?: GuildRoster; total?: number; approximate?: number
  more: boolean; paging: boolean; loadMore: () => void
}) {
  const [search, setSearch] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const groups = groupRoster(members, roles, guildId, roster)
  const rows = groups.flatMap(group => [{ label: group.label, count: group.rows.length, key: group.key }, ...group.rows])
  const loaded = groups.reduce((count, group) => count + group.rows.length, 0)
  const summary = query.trim() ? `${loaded} results` : total !== undefined ? `${loaded} shown · ${total} members`
    : approximate !== undefined ? `${loaded} shown · approximately ${approximate} members` : `${loaded} shown`
  // TanStack Virtual returns stateful callbacks for measuring this scroll container.
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scroll.current, estimateSize: index => 'label' in rows[index] ? 35 : 46,
    getItemKey: index => { const row = rows[index]; return 'label' in row ? `group-${row.key}` : row.member.user.id }, overscan: 6 })
  return <aside className="roster" aria-label="Members">
    <header className="roster-header"><UsersRound size={17} /><strong>Members</strong><span title={summary} aria-label={summary}>{query.trim() ? loaded : total ?? (approximate !== undefined ? `≈${approximate}` : loaded)}</span><button aria-label="Search members" className="icon-button" onClick={() => { setSearch(!search); if (search) onQuery('') }}><Search size={15} /></button></header>
    {search && <input className="roster-search" autoFocus aria-label="Search members by name" placeholder="Search members" value={query} onChange={event => onQuery(event.target.value)} />}
    <div ref={scroll} className="roster-body">
      {memberError && <p className="muted roster-empty">{memberError}</p>}
      {!memberError && rows.length === 0 && <p className="muted roster-empty">No members found.</p>}
      <div className="virtual-list" style={{ height: virtual.getTotalSize() }}>
        {virtual.getVirtualItems().map(row => {
          const item = rows[row.index]
          return <div className="virtual-row" key={row.key} style={{ transform: `translateY(${row.start}px)`, height: row.size }}>
            {'label' in item ? <div className="roster-group">{item.label} <small>{item.count}</small></div>
              : <button className={`member-row${item.status === 'offline' ? ' member-offline' : ''}`} onClick={() => onMember(item.member)}>
                <span className="member-avatar"><Avatar user={item.member.user} guildId={guildId} guildAvatar={item.member.avatar} small />
                  {item.status && !['offline', 'invisible'].includes(item.status) && <i className={`member-presence presence-${item.status}`} title={item.status} aria-label={item.status} />}</span>
                <span className="member-name" style={item.color ? { color: `#${item.color.toString(16).padStart(6, '0')}` } : undefined}>{memberName(item.member)}</span>
                {item.member.user.bot && <span className="app-tag">APP</span>}
              </button>}
          </div>
        })}
      </div>
      {more && <button className="secondary-button roster-more" onClick={loadMore} disabled={paging}>{paging ? 'Loading…' : 'Load more members'}</button>}
    </div>
  </aside>
}
