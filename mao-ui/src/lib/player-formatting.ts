import type { PlaybackSessionResponse } from '../api/generated/types/PlaybackSessionResponse'

export function resolveStreamStartTime(session: PlaybackSessionResponse): number {
  const isDirect = Boolean(session.stream_url && !session.stream_url.includes('.m3u8'))
  if (isDirect) return 0
  return session.actual_start_seconds ?? session.start_seconds
}

export function formatTime(seconds: number): string {
  if (!seconds || !isFinite(seconds) || isNaN(seconds) || seconds < 0) return '00:00:00'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

export function formatLanguageName(lang?: string | null): string {
  if (!lang) return ''
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'language' })
    return dn.of(lang) || lang
  } catch {
    return lang
  }
}

const GENERIC_AUDIO_TOKENS = new Set([
  'audio', 'track', 'surround', 'stereo', 'mono', 'channels', 'channel', 'ch',
  'dts', 'dtshd', 'hd', 'ma', 'hra', 'es', 'x', 'dd', 'dd+', 'ddp', 'eac3', 'ac3',
  'dolby', 'digital', 'plus', 'truehd', 'atmos', 'aac', 'lc', 'he', 'flac', 'opus',
  'pcm', 'lpcm', 'mp3', 'vorbis', 'mpeg', '5.1', '7.1', '2.0', '1.0', '6.1', '51', '71', '20',
])

const FILENAME_EXT_RE =
  /\.(mkv|mp4|m4v|avi|mov|ts|m2ts|webm|mka|mks|ac3|eac3|dts|dtshd|aac|flac|mp3|wav|ogg|opus|srt|ass|ssa|vtt|sub|idx|sup)$/i

const RELEASE_FILENAME_RE =
  /(?:^|[._\s-])(2160p|1080p|720p|480p|bluray|blu-ray|bdrip|remux|web-dl|webdl|webrip|hdrip|hdtv|x264|x265|h264|h265|hevc|av1|10bit)(?:[._\s-]|$)/i

export function isFilenameTrackName(trackName: string): boolean {
  const trimmed = trackName.trim()
  if (!trimmed) return false
  if (FILENAME_EXT_RE.test(trimmed)) return true
  if ((trimmed.includes('/') || trimmed.includes('\\')) && /\.[a-z0-9]{2,5}$/i.test(trimmed)) {
    return true
  }
  const dotParts = trimmed.split('.')
  if (dotParts.length >= 3 && !trimmed.includes(' ') && RELEASE_FILENAME_RE.test(trimmed)) {
    return true
  }
  if (RELEASE_FILENAME_RE.test(trimmed) && (dotParts.length >= 4 || trimmed.split('_').length >= 4)) {
    return true
  }
  return false
}

function isLangAndCodecTrackName(
  trackName: string,
  langName: string,
  rawLang?: string | null,
  codec?: string | null,
  channels?: string | null
): boolean {
  const knownTokens = new Set<string>(GENERIC_AUDIO_TOKENS)
  for (const src of [langName, rawLang, codec, channels]) {
    if (!src) continue
    for (const tok of src.toLowerCase().split(/[^a-z0-9.+]+/)) {
      if (tok) knownTokens.add(tok)
    }
  }
  const nameTokens = trackName
    .toLowerCase()
    .split(/[^a-z0-9.+]+/)
    .filter(Boolean)
  if (nameTokens.length === 0) return true
  return nameTokens.every((tok) => knownTokens.has(tok) || /^\d+(\.\d+)?$/.test(tok))
}

export function formatAudioTrackLabel(track: {
  id: number
  language?: string | null
  codec?: string | null
  channels?: string | null
  track_name?: string | null
}): string {
  const lang = formatLanguageName(track.language)
  const codecAndChannels = [track.codec, track.channels].filter(Boolean).join(' ')
  const base = [lang, codecAndChannels].filter(Boolean).join(' ') || `Track ${track.id}`
  const trimmedName = track.track_name?.trim()
  if (
    trimmedName &&
    !isFilenameTrackName(trimmedName) &&
    !isLangAndCodecTrackName(trimmedName, lang, track.language, track.codec, track.channels)
  ) {
    return `${base} - ${trimmedName}`
  }
  return base
}

const GENERIC_SUBTITLE_TOKENS = new Set([
  'sub', 'subs', 'subtitle', 'subtitles', 'track', 'srt', 'subrip', 'ass', 'ssa',
  'vtt', 'webvtt', 'utf8', 'utf-8', 'tx3g', 'mov_text', 'sdh', 'cc', 'hi',
  'hearing', 'impaired', 'forced', 'full',
])

function isRedundantSubtitleTrackName(
  trackName: string,
  langName: string,
  rawLang?: string | null,
  format?: string | null
): boolean {
  const knownTokens = new Set<string>(GENERIC_SUBTITLE_TOKENS)
  for (const src of [langName, rawLang, format]) {
    if (!src) continue
    for (const tok of src.toLowerCase().split(/[^a-z0-9.+_-]+/)) {
      if (tok) knownTokens.add(tok)
    }
  }
  const nameTokens = trackName
    .toLowerCase()
    .split(/[^a-z0-9.+]+/)
    .filter(Boolean)
  if (nameTokens.length === 0) return true
  return nameTokens.every((tok) => knownTokens.has(tok) || /^\d+$/.test(tok))
}

export function formatSubtitleTrackLabel(track: {
  id: number
  language?: string | null
  format?: string | null
  track_name?: string | null
  is_sdh?: boolean | null
  is_forced?: boolean | null
}): string {
  const lang = formatLanguageName(track.language) || `Track ${track.id}`
  const trimmedName = track.track_name?.trim() || ''

  const hasCC = /\bcc\b/i.test(trimmedName)
  const hasSDH = Boolean(track.is_sdh) || /\bsdh\b/i.test(trimmedName)
  const badges: string[] = []
  if (hasSDH) badges.push('SDH')
  else if (hasCC) badges.push('CC')
  if (track.is_forced) badges.push('Forced')

  const badgeSuffix = badges.length > 0 ? ` (${badges.join('/')})` : ''
  if (
    trimmedName &&
    !isFilenameTrackName(trimmedName) &&
    !isRedundantSubtitleTrackName(trimmedName, lang, track.language, track.format)
  ) {
    return `${lang}${badgeSuffix} - ${trimmedName}`
  }
  return `${lang}${badgeSuffix}`
}

export function selectForcedSubtitleTrack<
  T extends { language?: string | null; is_forced?: boolean | null },
>(
  subtitleTracks?: T[] | null,
  audioLanguage?: string | null,
  preferredLanguages?: string[] | null
): T | undefined {
  if (!subtitleTracks || subtitleTracks.length === 0) return undefined
  const forced = subtitleTracks.filter((t) => Boolean(t.is_forced))
  if (forced.length === 0) return undefined

  const matchesLang = (trackLang?: string | null, targetLang?: string | null) => {
    if (!trackLang || !targetLang) return false
    const a = formatLanguageName(trackLang).toLowerCase()
    const b = formatLanguageName(targetLang).toLowerCase()
    return Boolean(a && b && a === b)
  }

  if (audioLanguage) {
    const match = forced.find((t) => matchesLang(t.language, audioLanguage))
    if (match) return match
  }

  if (preferredLanguages && preferredLanguages.length > 0) {
    for (const pref of preferredLanguages) {
      const match = forced.find((t) => matchesLang(t.language, pref))
      if (match) return match
    }
  }

  if (forced.length === 1) return forced[0]
  return forced.find((t) => matchesLang(t.language, 'en'))
}
