export interface SubtitleCue {
  start: number
  end: number
  text: string
}

export interface CueTextSegment {
  text: string
  italic?: boolean
  bold?: boolean
  underline?: boolean
}

function parseVttTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.')
  const parts = cleaned.split(':')
  if (parts.length < 2 || parts.length > 3) return null

  let hours = 0
  let minutes = 0
  let seconds = 0

  if (parts.length === 3) {
    hours = Number.parseInt(parts[0], 10)
    minutes = Number.parseInt(parts[1], 10)
    seconds = Number.parseFloat(parts[2])
  } else {
    minutes = Number.parseInt(parts[0], 10)
    seconds = Number.parseFloat(parts[1])
  }

  if (Number.isNaN(hours) || Number.isNaN(minutes) || Number.isNaN(seconds)) {
    return null
  }
  return hours * 3600 + minutes * 60 + seconds
}

/**
 * Parses a WebVTT document into an array of time-sorted SubtitleCue entries.
 */
export function parseWebVTT(vttText: string): SubtitleCue[] {
  const normalized = vttText.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const blocks = normalized.split(/\n{2,}/)
  const cues: SubtitleCue[] = []

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd())
    if (lines.length === 0) continue

    const first = lines[0].trim()
    if (!first || first.startsWith('WEBVTT') || first.startsWith('NOTE') || first.startsWith('STYLE') || first.startsWith('REGION')) {
      continue
    }

    let timingLineIdx = -1
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes('-->')) {
        timingLineIdx = i
        break
      }
    }
    if (timingLineIdx === -1) continue

    const timingLine = lines[timingLineIdx]
    const arrowIdx = timingLine.indexOf('-->')
    const startRaw = timingLine.slice(0, arrowIdx).trim()
    const restRaw = timingLine.slice(arrowIdx + 3).trim()
    const endRaw = restRaw.split(/\s+/)[0] || ''

    const start = parseVttTimestamp(startRaw)
    const end = parseVttTimestamp(endRaw)
    if (start === null || end === null || end <= start) continue

    const text = lines
      .slice(timingLineIdx + 1)
      .join('\n')
      .trim()
    if (!text) continue

    cues.push({ start, end, text })
  }

  cues.sort((a, b) => a.start - b.start || a.end - b.end)
  return cues
}

/**
 * Returns all cues active at the given timestamp (in seconds).
 */
export function getActiveCues(cues: SubtitleCue[], timeSeconds: number): SubtitleCue[] {
  if (cues.length === 0 || timeSeconds < 0) return []

  // Binary search for the first cue whose start > timeSeconds
  let lo = 0
  let hi = cues.length - 1
  let upperBound = cues.length
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid].start > timeSeconds) {
      upperBound = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }

  const active: SubtitleCue[] = []
  // Scan backwards from upperBound - 1; stop early if cues end way before timeSeconds
  // (cues are sorted by start, not end, so check a reasonable window or until start is far back)
  for (let i = 0; i < upperBound; i++) {
    const cue = cues[i]
    if (cue.start <= timeSeconds && cue.end >= timeSeconds) {
      active.push(cue)
    }
  }
  return active
}

const ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
}

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITY_MAP[m] ?? m)
}

/**
 * Parses basic WebVTT inline formatting tags (<i>, <b>, <u>) into safe segments.
 */
export function parseCueTextSegments(rawLine: string): CueTextSegment[] {
  const segments: CueTextSegment[] = []
  const tagRegex = /<\/?([a-zA-Z0-9._-]+)(?:\s[^>]*)?>/g

  let italic = false
  let bold = false
  let underline = false
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = tagRegex.exec(rawLine)) !== null) {
    if (match.index > lastIndex) {
      const chunk = decodeHtmlEntities(rawLine.slice(lastIndex, match.index))
      if (chunk) {
        segments.push({ text: chunk, italic, bold, underline })
      }
    }

    const fullTag = match[0]
    const tagName = match[1].toLowerCase().split('.')[0]
    const isClosing = fullTag.startsWith('</')

    if (tagName === 'i') italic = !isClosing
    else if (tagName === 'b') bold = !isClosing
    else if (tagName === 'u') underline = !isClosing

    lastIndex = tagRegex.lastIndex
  }

  if (lastIndex < rawLine.length) {
    const tail = decodeHtmlEntities(rawLine.slice(lastIndex))
    if (tail) {
      segments.push({ text: tail, italic, bold, underline })
    }
  }

  return segments
}
