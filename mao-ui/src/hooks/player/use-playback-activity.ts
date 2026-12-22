import { useCallback, useRef } from 'react'

export type PlaybackActivityEvent = 'started_playing' | 'stopped_playing' | 'playback_error'

interface UsePlaybackActivityOptions {
  titleId: number
  mediaFileId?: number
  token: string | null
}

/**
 * Tracks and sends playback telemetry events (`started_playing`, `stopped_playing`, `playback_error`)
 * while deduplicating start/stop events per playback lifecycle.
 */
export function usePlaybackActivity({ titleId, mediaFileId, token }: UsePlaybackActivityOptions) {
  const hasLoggedStartRef = useRef(false)
  const hasLoggedStopRef = useRef(false)
  const tokenRef = useRef(token)
  tokenRef.current = token
  const mediaFileIdRef = useRef(mediaFileId)
  mediaFileIdRef.current = mediaFileId

  const sendPlaybackActivity = useCallback(
    (eventType: PlaybackActivityEvent, details?: string, keepalive = false) => {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (tokenRef.current) {
          headers.Authorization = `Bearer ${tokenRef.current}`
        }
        void fetch('/api/activity/events', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            event_type: eventType,
            movie_id: titleId,
            media_file_id: mediaFileIdRef.current ?? null,
            details: details ?? null,
          }),
          keepalive,
        }).catch(() => {})
      } catch {
        // Ignore telemetry errors
      }
    },
    [titleId]
  )

  return {
    hasLoggedStartRef,
    hasLoggedStopRef,
    sendPlaybackActivity,
  }
}
