import * as Dialog from '@radix-ui/react-dialog'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { X } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

export function IconButton({ label, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} className={`icon-button ${className}`} {...props} />
}

export function Modal({ title, description, children, onClose, wide }: {
  title: string; description: string; children: ReactNode; onClose: () => void; wide?: boolean
}) {
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
    <Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay" />
      <Dialog.Content className={`dialog ${wide ? 'dialog-wide' : ''}`}>
        <Dialog.Title>{title}</Dialog.Title>
        <Dialog.Description>{description}</Dialog.Description>
        <Dialog.Close asChild><IconButton label="Close dialog" className="dialog-close"><X size={17} /></IconButton></Dialog.Close>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}

export function Menu({ label, icon, items }: { label: string; icon: ReactNode; items: { label: string; action: () => void; danger?: boolean }[] }) {
  return <Dropdown.Root>
    <Dropdown.Trigger asChild><IconButton label={label}>{icon}</IconButton></Dropdown.Trigger>
    <Dropdown.Portal><Dropdown.Content align="end" sideOffset={5} className="dropdown">
      {items.map(item => <Dropdown.Item key={item.label} className={item.danger ? 'danger' : ''} onSelect={item.action}>{item.label}</Dropdown.Item>)}
    </Dropdown.Content></Dropdown.Portal>
  </Dropdown.Root>
}

export function BrandMark({ size = 23 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <path d="M7 5h8v4H9l-3 3v8l3 3h6v4H7l-5-5V10l5-5Zm10 0h8l5 5v12l-5 5h-8v-4h6l3-3v-8l-3-3h-6V5Z" fill="currentColor" />
    <path d="M11 13h4v6h-4zm6 0h4v6h-4z" fill="currentColor" />
  </svg>
}
