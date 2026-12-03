import { Search, UsersRound } from 'lucide-react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useRef, useState } from 'react'
import type { Member, Role } from './types'
import { displayName } from './types'
import { Avatar } from './Content'

export function Roster({ members, roles, query, onQuery, onMember, memberError, more, paging, loadMore }: {
  members: Member[]; roles: Role[]; query: string; onQuery: (query: string) => void; onMember: (member: Member) => void; memberError: string
  more: boolean; paging: boolean; loadMore: () => void
}) {
  const [search, setSearch] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const groups = new Map<string, Member[]>()
  const ranked = [...roles].sort((a, b) => b.position - a.position)
  for (const member of members) {
    const name = ranked.find(role => member.roles.includes(role.id))?.name || 'Members'
    groups.set(name, [...(groups.get(name) || []), member])
  }
  const rows = [...groups].flatMap(([name, group]) => [{ label: name, count: group.length }, ...group])
  // TanStack Virtual returns stateful callbacks for measuring this scroll container.
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scroll.current, estimateSize: index => 'label' in rows[index] ? 35 : 46, overscan: 6 })
  return <aside className="roster" aria-label="Members">
    <header className="roster-header"><UsersRound size={17} /><strong>Members</strong><span>{members.length}</span><button aria-label="Search members" className="icon-button" onClick={() => { setSearch(!search); if (search) onQuery('') }}><Search size={15} /></button></header>
    {search && <input className="roster-search" autoFocus aria-label="Search members by name" placeholder="Search members" value={query} onChange={event => onQuery(event.target.value)} />}
    <div ref={scroll} className="roster-body">
      {memberError && <p className="muted roster-empty">{memberError}</p>}
      {!memberError && rows.length === 0 && <p className="muted roster-empty">No members found.</p>}
      <div className="virtual-list" style={{ height: virtual.getTotalSize() }}>
        {virtual.getVirtualItems().map(row => {
          const item = rows[row.index]
          return <div className="virtual-row" key={row.key} style={{ transform: `translateY(${row.start}px)`, height: row.size }}>
            {'label' in item ? <div className="roster-group">{item.label} <small>{item.count}</small></div>
              : <button className="member-row" onClick={() => onMember(item)}><Avatar user={item.user} small /><span>{item.nick || displayName(item.user)}</span>{item.user.bot && <span className="app-tag">APP</span>}</button>}
          </div>
        })}
      </div>
      {more && <button className="secondary-button roster-more" onClick={loadMore} disabled={paging}>{paging ? 'Loading…' : 'Load more members'}</button>}
    </div>
  </aside>
}
