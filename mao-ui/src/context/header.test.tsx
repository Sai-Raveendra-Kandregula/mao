import { act, renderHook } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { describe, expect, it } from 'vite-plus/test'
import { HeaderProvider, useHeaderContext } from './header'

describe('HeaderContext', () => {
  it('throws outside HeaderProvider', () => {
    expect(() => renderHook(() => useHeaderContext())).toThrow(
      'useHeaderContext must be used with in HeaderProvider.'
    )
  })

  it('updates header type and resets to defaultType when called without argument', () => {
    const wrapper = ({ children }: PropsWithChildren) => (
      <HeaderProvider defaultType="floating">{children}</HeaderProvider>
    )
    const { result } = renderHook(() => useHeaderContext(), { wrapper })

    expect(result.current.type).toBe('floating')

    act(() => {
      result.current.setType('hidden')
    })
    expect(result.current.type).toBe('hidden')

    act(() => {
      result.current.setType()
    })
    expect(result.current.type).toBe('floating')
  })
})
