import { describe, expect, it } from 'vite-plus/test'
import { getActiveCues, parseCueTextSegments, parseWebVTT } from './subtitles'

describe('subtitles parser', () => {
  it('parses WebVTT cues, skips headers/notes/invalid blocks, and sorts by time', () => {
    const vtt = `WEBVTT

NOTE comment block

00:00:05.000 --> 00:00:08.500 align:start
Second line first

00:01.000 --> 00:03.000
First line
with two rows

00:00:04.000 --> 00:00:02.000
Invalid reversed cue

bad-timestamp --> 00:00:10.000
Ignored
`
    const cues = parseWebVTT(vtt)
    expect(cues).toEqual([
      { start: 1, end: 3, text: 'First line\nwith two rows' },
      { start: 5, end: 8.5, text: 'Second line first' },
    ])
  })

  it('getActiveCues finds all overlapping cues at a timestamp', () => {
    const cues = [
      { start: 1, end: 5, text: 'A' },
      { start: 3, end: 6, text: 'B' },
      { start: 7, end: 9, text: 'C' },
    ]
    expect(getActiveCues([], 2)).toEqual([])
    expect(getActiveCues(cues, -1)).toEqual([])
    expect(getActiveCues(cues, 4).map((c) => c.text)).toEqual(['A', 'B'])
    expect(getActiveCues(cues, 6.5)).toEqual([])
    expect(getActiveCues(cues, 8).map((c) => c.text)).toEqual(['C'])
  })

  it('parseCueTextSegments parses inline formatting tags and decodes entities', () => {
    expect(parseCueTextSegments('Hello <i>world</i> &amp; <b><u>team</u></b>!')).toEqual([
      { text: 'Hello ', italic: false, bold: false, underline: false },
      { text: 'world', italic: true, bold: false, underline: false },
      { text: ' & ', italic: false, bold: false, underline: false },
      { text: 'team', italic: false, bold: true, underline: true },
      { text: '!', italic: false, bold: false, underline: false },
    ])
  })
})
