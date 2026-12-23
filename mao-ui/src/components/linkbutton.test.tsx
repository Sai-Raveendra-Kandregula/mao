import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { LinkButton } from './linkbutton'

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    Link: ({ children, to, ...rest }: any) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
  }
})

describe('LinkButton', () => {
  it('renders link inside Button', () => {
    render(<LinkButton to="/search">Explore</LinkButton>)
    const link = screen.getByText('Explore').closest('a')
    expect(link).toHaveAttribute('href', '/search')
  })
})
