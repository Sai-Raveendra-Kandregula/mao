import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vite-plus/test'
import { ServerConfigTab } from './server-config-tab'

const mutateAsyncMock = vi.fn()

vi.mock('../../../api/generated/hooks/useGetServerConfig', () => ({
  useGetServerConfig: () => ({
    data: {
      server_name: 'My Mao',
      completion_threshold_percent: 90,
      watch_again_cooldown_days: 7,
      show_single_item_collections: true,
    },
    refetch: vi.fn(),
  }),
}))

vi.mock('../../../api/generated/hooks/useUpdateServerConfig', () => ({
  useUpdateServerConfig: () => ({
    mutateAsync: mutateAsyncMock,
    isPending: false,
  }),
}))

describe('ServerConfigTab', () => {
  it('populates config from query and saves updated config', async () => {
    mutateAsyncMock.mockResolvedValue({})
    const qc = new QueryClient()

    render(
      <QueryClientProvider client={qc}>
        <ServerConfigTab />
      </QueryClientProvider>
    )

    expect(screen.getByDisplayValue('My Mao')).toBeInTheDocument()
    const input = screen.getByDisplayValue('My Mao')
    fireEvent.change(input, { target: { value: 'Home Theater' } })

    // Adjust sliders & toggle single-item collections switch
    const sliders = screen.getAllByRole('slider')
    fireEvent.change(sliders[0], { target: { value: '85' } })
    fireEvent.change(sliders[1], { target: { value: '0' } })
    fireEvent.click(screen.getByRole('switch'))

    fireEvent.submit(input.closest('form')!)

    await waitFor(() => {
      expect(mutateAsyncMock).toHaveBeenCalled()
    })
    expect(screen.getByText(/Configuration saved successfully!/i)).toBeInTheDocument()

    // Error state on failed save
    mutateAsyncMock.mockRejectedValueOnce({ data: { error: 'Save rejected' } })
    fireEvent.submit(input.closest('form')!)
    await waitFor(() => {
      expect(screen.getByText(/Save rejected/i)).toBeInTheDocument()
    })
  })
})
