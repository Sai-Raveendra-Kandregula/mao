import { useNavigate } from "@tanstack/react-router"
import { useCallback } from "react";

const FROM_START_KEY = "PLAY_FROM_START"
const START_AT_KEY = "PLAY_START_AT"
const MEDIA_ID_KEY = "PLAY_MEDIA_ID"

export function setPlaybackStartAt(seconds?: number) {
    if (typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0) {
        sessionStorage.setItem(START_AT_KEY, String(seconds))
    } else {
        sessionStorage.removeItem(START_AT_KEY)
    }
}

export function getPlaybackStartAtAtomic(): number | null {
    const val = sessionStorage.getItem(START_AT_KEY)
    if (val === null) return null
    sessionStorage.removeItem(START_AT_KEY)
    const parsed = Number(val)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

export function setPlaybackMediaId(mediaId?: number) {
    if (typeof mediaId === "number" && Number.isFinite(mediaId) && mediaId > 0) {
        sessionStorage.setItem(MEDIA_ID_KEY, String(mediaId))
    } else {
        sessionStorage.removeItem(MEDIA_ID_KEY)
    }
}

export function getPlaybackMediaIdAtomic(): number | null {
    const val = sessionStorage.getItem(MEDIA_ID_KEY)
    if (val === null) return null
    sessionStorage.removeItem(MEDIA_ID_KEY)
    const parsed = Number(val)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

// Store Play options in session storage (atomic one-shot read+clear on player mount)
export function usePlayTitle(title_id?: number, mediaId?: number) {
    const navigate = useNavigate();

    const play = useCallback(({
        media_id,
        from_start = false,
    } : {
        from_start?: boolean
        media_id?: number
    }) => {
        if (!title_id) {
            return
        }
        if (from_start) {
            sessionStorage.setItem(FROM_START_KEY, "true")
        }
        setPlaybackMediaId(media_id || mediaId)

        void navigate({
            to: '/play',
            search: {
                title_id,
            },
        })
    }, [navigate, title_id, mediaId])

    return {
        play,
    }

}

// Consume play from start flag atomically from the session storage. 
export function getPlaybackFromStartOptionAtomic(): boolean {
    const val = sessionStorage.getItem(FROM_START_KEY)
    if (val) {
        sessionStorage.removeItem(FROM_START_KEY)
        return val === "true"
    }
    return false
}