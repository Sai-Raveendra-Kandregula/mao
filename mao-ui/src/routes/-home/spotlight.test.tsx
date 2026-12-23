import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { HeroSpotlight } from './spotlight'

const navigateMock = vi.fn()
const focusableHandlers = vi.hoisted(() => new Map<string, any>())

vi.mock('@noriginmedia/norigin-spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noriginmedia/norigin-spatial-navigation')>()
  return {
    ...actual,
    useFocusable: (opts: any) => {
      if (opts?.focusKey) focusableHandlers.set(opts.focusKey, opts)
      return actual.useFocusable(opts)
    },
  }
})

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>()
  return {
    ...actual,
    useNavigate: () => navigateMock,
    Link: ({ children, onClick, ...rest }: any) => (
      <a href="#" onClick={onClick} {...rest}>
        {children}
      </a>
    ),
  }
})

describe('HeroSpotlight', () => {
  it('renders active spotlight movie, switches indicators, and navigates on click', () => {
    navigateMock.mockReset()
    const qc = new QueryClient()
    ;(qc as any).query = vi.fn().mockResolvedValue({})

    render(
      <QueryClientProvider client={qc}>
        <HeroSpotlight
          movies={[
            {
              id: 1,
              title: 'Dune',
              overview: 'Arrakis awaits.',
              release_date: '2021-10-22',
              images: { backdrop_url: '/b/1.jpg', logo_url: '/l/1.png' },
            } as any,
            {
              id: 2,
              title: 'Arrival',
              overview: 'First contact.',
              release_date: '2016-11-11',
              images: { backdrop_url: '/b/2.jpg' },
            } as any,
          ]}
        />
      </QueryClientProvider>
    )

    expect(screen.getByText('Arrakis awaits.')).toBeInTheDocument()
    vi.useFakeTimers()
    act(() => {
      focusableHandlers.get('HERO_SPOTLIGHT')?.onFocus?.()
      focusableHandlers.get('HERO_SPOTLIGHT')?.onArrowPress?.('right')
      focusableHandlers.get('HERO_SPOTLIGHT')?.onArrowPress?.('left')
      vi.advanceTimersByTime(8000)
      focusableHandlers.get('HERO_SPOTLIGHT')?.onEnterPress?.()
    })
    vi.useRealTimers()

    fireEvent.click(screen.getAllByRole('button')[0])
    expect(navigateMock).toHaveBeenCalled()
  })
})
