import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { MovieReactionPicker } from './movie-reaction-picker'

const setMutate = vi.fn()
const deleteMutate = vi.fn()

vi.mock('../../api/generated/hooks/useSetMovieReaction', () => ({
  useSetMovieReaction: () => ({ mutate: setMutate, isPending: false }),
}))

vi.mock('../../api/generated/hooks/useDeleteMovieReaction', () => ({
  useDeleteMovieReaction: () => ({ mutate: deleteMutate, isPending: false }),
}))

describe('MovieReactionPicker', () => {
  it('renders Dislike, Like, Love buttons and triggers set/delete mutations on toggle', () => {
    setMutate.mockReset()
    deleteMutate.mockReset()
    const onChange = vi.fn()
    const onInteract = vi.fn()
    const qc = new QueryClient()

    render(
      <QueryClientProvider client={qc}>
        <MovieReactionPicker movieId={99} value={null} onChange={onChange} onInteract={onInteract} />
      </QueryClientProvider>
    )

    const likeBtn = screen.getByRole('button', { name: /^like$/i, pressed: false })
    fireEvent.click(likeBtn)

    expect(onInteract).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('like')
    expect(setMutate).toHaveBeenCalledWith(
      { path: { id: 99 }, body: { reaction: 'like' } },
      expect.any(Object)
    )

    // Clicking the already-selected reaction clears it
    fireEvent.click(screen.getByRole('button', { name: /^like$/i, pressed: true }))
    expect(onChange).toHaveBeenCalledWith(null)
    expect(deleteMutate).toHaveBeenCalledWith({ path: { id: 99 } }, expect.any(Object))

    // Trigger Dislike and Love + mutation callbacks
    fireEvent.click(screen.getByRole('button', { name: /^dislike$/i }))
    fireEvent.click(screen.getByRole('button', { name: /^love$/i }))
    const setOpts = setMutate.mock.calls[0][1]
    setOpts?.onSuccess?.()
    setOpts?.onError?.()
    const delOpts = deleteMutate.mock.calls[0][1]
    delOpts?.onSuccess?.()
    delOpts?.onError?.()
  })
})
