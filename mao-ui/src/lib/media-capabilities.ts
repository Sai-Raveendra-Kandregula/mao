import type { ClientPlaybackCapabilities } from '../api/generated/types/ClientPlaybackCapabilities'

interface CodecProbe {
    codec: string
    mimes: string[]
    primaryMime: string
}

const VIDEO_PROBES: CodecProbe[] = [
    {
        codec: 'h264',
        primaryMime: 'video/mp4; codecs="avc1.640028"',
        mimes: [
            'video/mp4; codecs="avc1.640028"',
            'video/mp4; codecs="avc1.4d401f"',
            'video/mp4; codecs="avc1.42E01E"',
        ],
    },
    {
        codec: 'hevc',
        primaryMime: 'video/mp4; codecs="hvc1.1.6.L120.90"',
        mimes: [
            'video/mp4; codecs="hvc1.1.6.L120.90"',
            'video/mp4; codecs="hev1.1.6.L120.90"',
            'video/mp4; codecs="hvc1.2.4.L120.90"',
        ],
    },
    {
        codec: 'vp9',
        primaryMime: 'video/mp4; codecs="vp09.00.41.08"',
        mimes: [
            'video/mp4; codecs="vp09.00.41.08"',
            'video/webm; codecs="vp9"',
        ],
    },
    {
        codec: 'av1',
        primaryMime: 'video/mp4; codecs="av01.0.08M.08"',
        mimes: ['video/mp4; codecs="av01.0.08M.08"'],
    },
]

const AUDIO_PROBES: CodecProbe[] = [
    {
        codec: 'eac3',
        primaryMime: 'audio/mp4; codecs="ec-3"',
        mimes: [
            'audio/mp4; codecs="ec-3"',
            'video/mp4; codecs="avc1.4d401f, ec-3"',
        ],
    },
    {
        codec: 'ac3',
        primaryMime: 'audio/mp4; codecs="ac-3"',
        mimes: [
            'audio/mp4; codecs="ac-3"',
            'video/mp4; codecs="avc1.4d401f, ac-3"',
        ],
    },
    {
        codec: 'aac',
        primaryMime: 'audio/mp4; codecs="mp4a.40.2"',
        mimes: [
            'audio/mp4; codecs="mp4a.40.2"',
            'audio/mp4; codecs="mp4a.40.5"',
        ],
    },
    {
        codec: 'opus',
        primaryMime: 'audio/mp4; codecs="opus"',
        mimes: [
            'audio/mp4; codecs="opus"',
            'audio/webm; codecs="opus"',
        ],
    },
    {
        codec: 'flac',
        primaryMime: 'audio/mp4; codecs="flac"',
        mimes: [
            'audio/mp4; codecs="flac"',
            'audio/flac',
        ],
    },
    {
        codec: 'mp3',
        primaryMime: 'audio/mp4; codecs="mp4a.40.34"',
        mimes: [
            'audio/mp4; codecs="mp4a.40.34"',
            'audio/mp4; codecs="mp3"',
        ],
    },
    {
        codec: 'dts',
        primaryMime: 'audio/mp4; codecs="dtsc"',
        mimes: [
            'audio/mp4; codecs="dtsc"',
            'audio/mp4; codecs="dtse"',
        ],
    },
    {
        codec: 'truehd',
        primaryMime: 'audio/mp4; codecs="mlpa"',
        mimes: ['audio/mp4; codecs="mlpa"'],
    },
]

let cachedCapabilities: ClientPlaybackCapabilities | null = null
let pendingProbe: Promise<ClientPlaybackCapabilities> | null = null

function isMimeSupported(mime: string, videoEl: HTMLVideoElement | null): boolean {
    if (typeof MediaSource !== 'undefined' && typeof MediaSource.isTypeSupported === 'function') {
        try {
            if (MediaSource.isTypeSupported(mime)) {
                return true
            }
        } catch {
            // Fall back to canPlayType
        }
    }
    if (videoEl && typeof videoEl.canPlayType === 'function') {
        try {
            const res = videoEl.canPlayType(mime)
            return res === 'probably' || res === 'maybe'
        } catch {
            return false
        }
    }
    return false
}

async function probeAudioChannels(
    codec: string,
    mime: string,
    hasMSE: boolean
): Promise<number> {
    const defaultChannels = codec === 'eac3' || codec === 'ac3' ? 6 : 2
    if (
        typeof navigator === 'undefined' ||
        !navigator.mediaCapabilities ||
        typeof navigator.mediaCapabilities.decodingInfo !== 'function'
    ) {
        return defaultChannels
    }

    const mediaType = hasMSE ? 'media-source' : 'file'
    try {
        const res6 = await navigator.mediaCapabilities.decodingInfo({
            type: mediaType,
            audio: {
                contentType: mime,
                channels: '6',
            },
        })
        if (res6.supported) {
            return 6
        }
        const res2 = await navigator.mediaCapabilities.decodingInfo({
            type: mediaType,
            audio: {
                contentType: mime,
                channels: '2',
            },
        })
        if (res2.supported) {
            return 2
        }
    } catch {
        return defaultChannels
    }
    return defaultChannels
}

function buildSyncCapabilities(): ClientPlaybackCapabilities {
    if (typeof document === 'undefined') {
        return {
            video_codecs: ['h264'],
            audio_codecs: ['aac', 'mp3'],
            audio_channel_codecs: { aac: 2, mp3: 2 },
            max_audio_channels: 2,
        }
    }

    const videoEl = document.createElement('video')
    const videoCodecs = VIDEO_PROBES
        .filter((p) => p.mimes.some((m) => isMimeSupported(m, videoEl)))
        .map((p) => p.codec)

    const audioCodecs = AUDIO_PROBES
        .filter((p) => p.mimes.some((m) => isMimeSupported(m, videoEl)))
        .map((p) => p.codec)

    const audioChannelCodecs: Record<string, number> = {}
    let maxChannels = 2
    for (const codec of audioCodecs) {
        const ch = codec === 'eac3' || codec === 'ac3' || codec === 'dts' || codec === 'truehd' ? 6 : 2
        audioChannelCodecs[codec] = ch
        if (ch > maxChannels) maxChannels = ch
    }

    return {
        video_codecs: videoCodecs.length > 0 ? videoCodecs : ['h264'],
        audio_codecs: audioCodecs.length > 0 ? audioCodecs : ['aac'],
        audio_channel_codecs: audioChannelCodecs,
        max_audio_channels: maxChannels,
    }
}

/**
 * Probes and caches the current browser/TV player's supported video/audio codecs
 * and per-codec channel capabilities for playback session negotiation.
 */
export async function getClientPlaybackCapabilities(): Promise<ClientPlaybackCapabilities> {
    if (cachedCapabilities) {
        return cachedCapabilities
    }
    if (pendingProbe) {
        return pendingProbe
    }

    pendingProbe = (async () => {
        const base = buildSyncCapabilities()
        const hasMSE = typeof MediaSource !== 'undefined' && typeof MediaSource.isTypeSupported === 'function'
        const channelCodecs: Record<string, number> = { ...(base.audio_channel_codecs || {}) }
        let maxChannels = base.max_audio_channels ?? 2

        const multichannelCandidates = (base.audio_codecs || []).filter(
            (c) => c === 'eac3' || c === 'ac3' || c === 'aac'
        )
        await Promise.all(
            multichannelCandidates.map(async (codec) => {
                const probe = AUDIO_PROBES.find((p) => p.codec === codec)
                if (!probe) return
                const ch = await probeAudioChannels(codec, probe.primaryMime, hasMSE)
                channelCodecs[codec] = ch
                if (ch > maxChannels) {
                    maxChannels = ch
                }
            })
        )

        const resolved: ClientPlaybackCapabilities = {
            video_codecs: base.video_codecs,
            audio_codecs: base.audio_codecs,
            audio_channel_codecs: channelCodecs,
            max_audio_channels: maxChannels,
        }
        cachedCapabilities = resolved
        return resolved
    })()

    return pendingProbe
}

/**
 * Returns cached capabilities synchronously if already probed, otherwise performs
 * a fast synchronous MediaSource/canPlayType check and kicks off async refinement.
 */
export function getCachedClientPlaybackCapabilities(): ClientPlaybackCapabilities {
    if (cachedCapabilities) {
        return cachedCapabilities
    }
    void getClientPlaybackCapabilities()
    return buildSyncCapabilities()
}
