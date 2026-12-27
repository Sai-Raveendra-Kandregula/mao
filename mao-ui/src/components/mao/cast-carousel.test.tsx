import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { CastCarousel, CrewCarousel } from './cast-carousel'

const navigateMock = vi.fn()

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
  }
})

describe('CastCarousel & CrewCarousel', () => {
  it('renders merged cast and key crew in original order and navigates on person click', () => {
    navigateMock.mockReset()
    render(
      <>
        <CastCarousel
          cast={[
            { id: 1, name: 'Timothée Chalamet', character: 'Paul Atreides', popularity: 90, profile_path: '/p1.jpg' } as any,
            { id: 1, name: 'Timothée Chalamet', character: 'MuadDib', popularity: 95 } as any,
          ]}
        />
        <CrewCarousel
          crew={[
            { id: 2, name: 'Denis Villeneuve', job: 'Director', popularity: 80 } as any,
            { id: 2, name: 'Denis Villeneuve', job: 'Screenplay', popularity: 85 } as any,
            { id: 3, name: 'Hans Zimmer', job: 'Original Music Composer', popularity: 75 } as any,
            { id: 4, name: 'Ignored Grip', job: 'Best Boy Grip', popularity: 100 } as any,
          ]}
        />
      </>
    )

    expect(screen.getByText('Cast')).toBeInTheDocument()
    expect(screen.getByText('Timothée Chalamet')).toBeInTheDocument()
    expect(screen.getByText('Paul Atreides, MuadDib')).toBeInTheDocument()

    expect(screen.getByText('Crew')).toBeInTheDocument()
    expect(screen.getByText('Denis Villeneuve')).toBeInTheDocument()
    expect(screen.getByText('Director, Writer')).toBeInTheDocument()
    expect(screen.getByText('Hans Zimmer')).toBeInTheDocument()
    expect(screen.getByText('Music Director')).toBeInTheDocument()
    expect(screen.queryByText('Ignored Grip')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('Denis Villeneuve'))
    expect(navigateMock).toHaveBeenCalledWith({
      to: '/person-{$id}',
      params: { id: '2' },
      search: { fromTrigger: 'person_2' },
    })
  })
})
