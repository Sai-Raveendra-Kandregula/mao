import { describe, expect, it } from 'vite-plus/test'
import { formatBytes } from './size'

describe('formatBytes', () => {
  it('formats zero bytes', () => {
    expect(formatBytes(0)).toBe('0 B')
  })

  it('formats bytes, KB, MB, GB, and TB', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1024)).toBe('1 KB')
    expect(formatBytes(1536, 2)).toBe('1.5 KB')
    expect(formatBytes(1048576)).toBe('1 MB')
    expect(formatBytes(1073741824 * 2.5)).toBe('2.5 GB')
    expect(formatBytes(1099511627776)).toBe('1 TB')
  })

  it('clamps negative decimals to 0', () => {
    expect(formatBytes(1536, -2)).toBe('2 KB')
  })
})
