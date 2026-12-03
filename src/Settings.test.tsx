import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Settings } from './Settings'
import { usePreferences } from './store'

afterEach(() => {
  cleanup()
  usePreferences.getState().set({ theme: 'dark', density: 'comfortable' })
})

describe('Appearance settings', () => {
  it('updates theme and density through accessible controls', () => {
    render(<Settings connection={{ state: 'offline' }} onAccounts={vi.fn()} onClear={vi.fn()} />)
    const light = screen.getByRole('button', { name: 'light' })
    fireEvent.click(light)
    fireEvent.click(screen.getByRole('button', { name: 'compact' }))
    expect(light.getAttribute('aria-pressed')).toBe('true')
    expect(usePreferences.getState().theme).toBe('light')
    expect(usePreferences.getState().density).toBe('compact')
  })
})
