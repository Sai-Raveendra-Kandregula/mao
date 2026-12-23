import { describe, expect, it } from 'vite-plus/test'
import {
  formatAudioTrackLabel,
  formatLanguageName,
  formatSubtitleTrackLabel,
  formatTime,
  isFilenameTrackName,
  resolveStreamStartTime,
  selectForcedSubtitleTrack,
} from './player-formatting'
import type { PlaybackSessionResponse } from '../api/generated/types/PlaybackSessionResponse'

describe('player-formatting', () => {
  it('resolveStreamStartTime returns 0 for direct streams and session offset for HLS', () => {
    const direct = {
      stream_id: 's1',
      stream_url: '/api/media/1/stream',
      start_seconds: 120,
    } as PlaybackSessionResponse
    expect(resolveStreamStartTime(direct)).toBe(0)

    const hlsActual = {
      stream_id: 's2',
      stream_url: '/api/media/1/hls/master.m3u8',
      start_seconds: 120,
      actual_start_seconds: 118,
    } as PlaybackSessionResponse
    expect(resolveStreamStartTime(hlsActual)).toBe(118)

    const hlsFallback = {
      stream_id: 's3',
      stream_url: '/api/media/1/hls/master.m3u8',
      start_seconds: 95,
    } as PlaybackSessionResponse
    expect(resolveStreamStartTime(hlsFallback)).toBe(95)
  })

  it('formatTime formats valid seconds and falls back on invalid values', () => {
    expect(formatTime(0)).toBe('00:00:00')
    expect(formatTime(-5)).toBe('00:00:00')
    expect(formatTime(Number.NaN)).toBe('00:00:00')
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('00:00:00')
    expect(formatTime(3661)).toBe('01:01:01')
  })

  it('formatLanguageName resolves ISO codes and handles invalid codes', () => {
    expect(formatLanguageName(null)).toBe('')
    expect(formatLanguageName('en')).toBe('English')
    expect(formatLanguageName('!!!')).toBe('!!!')
  })

  it('isFilenameTrackName detects extensions, paths, and scene release names', () => {
    expect(isFilenameTrackName('')).toBe(false)
    expect(isFilenameTrackName('Director Commentary')).toBe(false)
    expect(isFilenameTrackName('Movie.2024.srt')).toBe(true)
    expect(isFilenameTrackName('subtitles/eng.vtt')).toBe(true)
    expect(isFilenameTrackName('Movie.Name.2024.1080p.BluRay.x264')).toBe(true)
    expect(isFilenameTrackName('Movie_Name_2024_1080p_BluRay')).toBe(true)
  })

  it('formatAudioTrackLabel suppresses redundant or filename track names and keeps meaningful ones', () => {
    expect(
      formatAudioTrackLabel({
        id: 1,
        language: 'en',
        codec: 'DTS-HD MA',
        channels: '5.1',
        track_name: 'English DTS-HD MA 5.1',
      })
    ).toBe('English DTS-HD MA 5.1')

    expect(
      formatAudioTrackLabel({
        id: 2,
        language: 'en',
        codec: 'AC3',
        channels: '2.0',
        track_name: 'Commentary by Director',
      })
    ).toBe('English AC3 2.0 - Commentary by Director')

    expect(formatAudioTrackLabel({ id: 3 })).toBe('Track 3')
  })

  it('formatSubtitleTrackLabel builds SDH/CC/Forced badges and omits redundant names', () => {
    expect(
      formatSubtitleTrackLabel({
        id: 1,
        language: 'en',
        format: 'srt',
        track_name: 'English SDH',
        is_sdh: true,
        is_forced: false,
      })
    ).toBe('English (SDH)')

    expect(
      formatSubtitleTrackLabel({
        id: 2,
        language: 'en',
        format: 'srt',
        track_name: 'CC',
        is_sdh: false,
        is_forced: true,
      })
    ).toBe('English (CC/Forced)')

    expect(
      formatSubtitleTrackLabel({
        id: 3,
        language: 'ja',
        format: 'ass',
        track_name: 'Signs & Songs',
        is_sdh: false,
        is_forced: false,
      })
    ).toBe('Japanese - Signs & Songs')
  })

  it('selectForcedSubtitleTrack prioritizes audio language, preferred languages, single track, and English', () => {
    expect(selectForcedSubtitleTrack(undefined)).toBeUndefined()
    expect(selectForcedSubtitleTrack([{ language: 'en', is_forced: false }])).toBeUndefined()

    const tracks = [
      { id: 1, language: 'es', is_forced: true },
      { id: 2, language: 'en', is_forced: true },
      { id: 3, language: 'fr', is_forced: true },
    ]
    expect(selectForcedSubtitleTrack(tracks, 'es')).toEqual(tracks[0])
    expect(selectForcedSubtitleTrack(tracks, 'de', ['fr', 'en'])).toEqual(tracks[2])
    expect(selectForcedSubtitleTrack(tracks, 'de', ['it'])).toEqual(tracks[1])
    expect(selectForcedSubtitleTrack([{ id: 9, language: 'ja', is_forced: true }])).toEqual({
      id: 9,
      language: 'ja',
      is_forced: true,
    })
  })
})
