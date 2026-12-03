import { Bot, ChevronRight, Command, Copy, ExternalLink, Plus, Radio, Trash2 } from 'lucide-react'
import { api, desktop, errorText } from './api'
import { Avatar } from './Content'
import type { Account, Connection } from './types'
import { IconButton } from './ui'

type Props = {
  accounts: Account[]; current: string; connections: Record<string, Connection>; busy: boolean
  onDemo: () => void; onSelect: (id: string) => void; onAdd: () => void; onDisconnect: (id: string) => void
  onRemove: (id: string) => void; onIntent: (id: string, value: boolean) => void; notify: (message: string) => void
}
export function Accounts(props: Props) {
  function invitation(account: Account) {
    return `https://discord.com/oauth2/authorize?client_id=${account.applicationId}&scope=bot%20applications.commands&permissions=0`
  }
  return <div className="account-list stack">
    <button className="secondary-button account-demo" onClick={props.onDemo}><Command size={17} />Demo workspace<ChevronRight size={14} /></button>
    {props.accounts.map(account => {
      const connection = props.connections[account.id]
      return <section className="saved-account stack" key={account.id}>
        <div className="row-between"><button className="account-select" onClick={() => props.onSelect(account.id)}><Avatar user={{ ...account, bot: true }} small /><strong>{account.username}</strong></button>
          <span className="environment"><i className={`status-dot ${connection?.state || 'offline'}`} />{connection?.state || 'offline'}</span>
        </div>
        <div className="row-between"><span className="muted small-text">Application {account.applicationId}</span><IconButton label="Copy application ID" onClick={() => void navigator.clipboard.writeText(account.applicationId).then(() => props.notify('Application ID copied'), () => props.notify('Clipboard unavailable'))}><Copy size={14} /></IconButton></div>
        <label className="check"><input type="checkbox" checked={account.messageContent} disabled={props.busy} onChange={event => props.onIntent(account.id, event.target.checked)} /> Request Message Content Intent</label>
        {account.id === props.current && <small className="muted">Selected account</small>}
        {connection?.detail && <p className="error">{connection.detail}</p>}
        <div className="account-actions">
          <button className="secondary-button" onClick={() => void api.openUrl(invitation(account)).catch(reason => props.notify(errorText(reason)))}><ExternalLink size={14} />Invite bot</button>
          {connection?.state === 'online' || connection?.state === 'connecting' || connection?.state === 'reconnecting'
            ? <button className="secondary-button" onClick={() => props.onDisconnect(account.id)}><Radio size={14} />Disconnect Gateway</button>
            : <button className="secondary-button" onClick={() => props.onSelect(account.id)}><Radio size={14} />Connect</button>}
          <IconButton label="Remove account" disabled={props.busy} onClick={() => props.onRemove(account.id)}><Trash2 size={16} /></IconButton>
        </div>
      </section>
    })}
    {desktop ? <><p className="muted small-text"><Bot size={14} /> Windows opens a masked password field for the bot token. Each connected bot consumes a Discord Gateway session.</p>
      <button className="primary-button" disabled={props.busy} onClick={props.onAdd}><Plus size={16} />{props.busy ? 'Working…' : 'Add bot account'}</button>
    </> : <p className="muted">Open the Windows application to connect a bot account.</p>}
  </div>
}
