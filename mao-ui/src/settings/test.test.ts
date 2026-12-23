import { describe, expect, it } from 'vite-plus/test'
import { BACKDROPIMAGE_ROOT } from './test'

describe('settings/test', () => {
  it('exports BACKDROPIMAGE_ROOT constant', () => {
    expect(BACKDROPIMAGE_ROOT).toContain('themoviedb.org')
  })
})
