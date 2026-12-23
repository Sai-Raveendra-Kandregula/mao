import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vite-plus/test'
import { useDocumentTitle } from './use-document-title'

describe('useDocumentTitle', () => {
  it('sets document.title with suffix and restores previous title on unmount', () => {
    document.title = 'Initial Title'
    const { rerender, unmount } = renderHook(({ title }) => useDocumentTitle(title), {
      initialProps: { title: 'Search' },
    })

    expect(document.title).toBe('Search • Mao')

    rerender({ title: 'Manage' })
    expect(document.title).toBe('Manage • Mao')

    unmount()
    expect(document.title).toBe('Initial Title')
  })
})
