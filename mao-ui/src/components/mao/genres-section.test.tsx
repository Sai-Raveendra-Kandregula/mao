import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { GenresSection } from './genres-section'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
  }
})

describe('GenresSection', () => {
  it('returns null when genres list is empty and navigates on genre selection', () => {
    navigateMock.mockReset()
    const { container, rerender } = render(<GenresSection genres={[]} fromTrigger="home_genre" />)
    expect(container.firstChild).toBeNull()

    rerender(<GenresSection genres={['Action', 'Science Fiction', 'Unknown Genre']} fromTrigger="home_genre" />)
    expect(screen.getByText('Genres')).toBeInTheDocument()
    expect(screen.getByText('Action')).toBeInTheDocument()
    expect(screen.getByText('Science Fiction')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Action'))
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/genre-{$genre_name}',
      params: { genre_name: 'Action' },
      search: expect.any(Function),
    })
  })
})
