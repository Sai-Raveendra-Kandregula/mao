import { describe, expect, it } from 'vite-plus/test'
import { cn } from './utils'

describe('lib/utils', () => {
  it('re-exports cn class merger', () => {
    expect(cn('a', false && 'b', 'c')).toBe('a c')
  })
})
