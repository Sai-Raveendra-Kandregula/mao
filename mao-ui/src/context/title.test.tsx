import { renderHook } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { describe, expect, it } from 'vite-plus/test'
import { TitleContext, useTitleContext, type TitleContextType } from './title'

describe('TitleContext', () => {
  it('throws outside TitleContext.Provider', () => {
    expect(() => renderHook(() => useTitleContext())).toThrow(
      'useTitleContext must be called from within TitleContext.Provider'
    )
  })

  it('returns provided context value', () => {
    const mockValue = { movieInfo: { data: { id: 1, title: 'Dune' } } } as unknown as TitleContextType
    const wrapper = ({ children }: PropsWithChildren) => (
      <TitleContext.Provider value={mockValue}>{children}</TitleContext.Provider>
    )
    const { result } = renderHook(() => useTitleContext(), { wrapper })
    expect(result.current).toBe(mockValue)
  })
})
