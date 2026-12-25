import { useNavigate } from "@tanstack/react-router"
import { useCallback } from "react";

const FROM_START_KEY = "PLAY_FROM_START"

// Store Play from start in session storage
export function usePlayTitle(title_id?: number, mediaId?: number) {
    const navigate = useNavigate();

    const play = useCallback(({
        media_id,
        from_start = false,
        fromTrigger,
    } : {
        from_start?: boolean
        media_id?: number
        fromTrigger?: string
    }) => {
        if (!title_id) {
            return
        }
        if (from_start) {
            sessionStorage.setItem(FROM_START_KEY, "true")
        }

        void navigate({
            to: '/play',
            search: {
                title_id,
                mediaId: media_id || mediaId,
                fromTrigger,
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