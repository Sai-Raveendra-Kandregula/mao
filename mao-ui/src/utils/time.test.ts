import { describe, expect, it } from 'vite-plus/test'
import { formatDuration } from './time'

describe('formatDuration', () => {
  it('returns null for missing or non-positive values', () => {
    expect(formatDuration(undefined)).toBeNull()
    expect(formatDuration(null)).toBeNull()
    expect(formatDuration(0)).toBeNull()
    expect(formatDuration(-60)).toBeNull()
  })

  it('formats durations under an hour in minutes only', () => {
    expect(formatDuration(45)).toBe('0m')
    expect(formatDuration(300)).toBe('5m')
    expect(formatDuration(3540)).toBe('59m')
  })

  it('formats durations of an hour or more with hours and minutes', () => {
    expect(formatDuration(3600)).toBe('1h 0m')
    expect(formatDuration(5430)).toBe('1h 30m')
    expect(formatDuration(8880)).toBe('2h 28m')
  })
})
