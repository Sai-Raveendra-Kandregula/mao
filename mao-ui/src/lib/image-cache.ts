const MAX_BLOB_CACHE_SIZE = 250
const MAX_DECODED_CACHE_SIZE = 32
const MAX_HIGH_CONCURRENCY = 4
const MAX_LOW_CONCURRENCY = 2

export type PreloadPriority = 'high' | 'low'

interface QueueItem {
    url: string
    priority: PreloadPriority
    resolve: () => void
}

const blobUrlCache = new Map<string, string>()
const decodedImageCache = new Map<string, HTMLImageElement>()
const inFlightFetches = new Map<string, Promise<void>>()
const pendingQueue: QueueItem[] = []
const queuedUrls = new Set<string>()
let activeFetches = 0

function touchLru<K, V>(map: Map<K, V>, key: K, value: V) {
    if (map.has(key)) {
        map.delete(key)
    }
    map.set(key, value)
}

function setBlobCache(url: string, blobUrl: string) {
    if (blobUrlCache.has(url)) {
        const prev = blobUrlCache.get(url)
        if (prev && prev !== blobUrl) {
            URL.revokeObjectURL(prev)
        }
        blobUrlCache.delete(url)
    } else if (blobUrlCache.size >= MAX_BLOB_CACHE_SIZE) {
        const oldestKey = blobUrlCache.keys().next().value
        if (oldestKey !== undefined) {
            const oldestBlobUrl = blobUrlCache.get(oldestKey)
            blobUrlCache.delete(oldestKey)
            if (oldestBlobUrl) {
                URL.revokeObjectURL(oldestBlobUrl)
            }
        }
    }
    blobUrlCache.set(url, blobUrl)
}

function retainDecodedImage(url: string, src: string) {
    if (decodedImageCache.has(url)) {
        const existing = decodedImageCache.get(url)!
        touchLru(decodedImageCache, url, existing)
        return
    }

    if (decodedImageCache.size >= MAX_DECODED_CACHE_SIZE) {
        const oldestKey = decodedImageCache.keys().next().value
        if (oldestKey !== undefined) {
            decodedImageCache.delete(oldestKey)
        }
    }

    const img = new Image()
    img.decoding = 'async'
    img.src = src
    decodedImageCache.set(url, img)
    if (typeof img.decode === 'function') {
        img.decode().catch(() => {})
    }
}

function pumpQueue() {
    while (pendingQueue.length > 0) {
        const next = pendingQueue[0]
        const limit = next.priority === 'high' ? MAX_HIGH_CONCURRENCY : MAX_LOW_CONCURRENCY
        if (activeFetches >= limit) {
            return
        }

        pendingQueue.shift()
        queuedUrls.delete(next.url)

        if (blobUrlCache.has(next.url)) {
            const cachedBlob = blobUrlCache.get(next.url)!
            touchLru(blobUrlCache, next.url, cachedBlob)
            if (next.priority === 'high') {
                retainDecodedImage(next.url, cachedBlob)
            }
            next.resolve()
            continue
        }

        activeFetches++
        const promise = fetch(next.url, { credentials: 'same-origin' })
            .then((res) => {
                if (!res.ok) throw new Error(`HTTP ${res.status}`)
                return res.blob()
            })
            .then((blob) => {
                const blobUrl = URL.createObjectURL(blob)
                setBlobCache(next.url, blobUrl)
                if (next.priority === 'high') {
                    retainDecodedImage(next.url, blobUrl)
                }
            })
            .catch(() => {
                if (next.priority === 'high') {
                    retainDecodedImage(next.url, next.url)
                }
            })
            .finally(() => {
                inFlightFetches.delete(next.url)
                activeFetches--
                next.resolve()
                pumpQueue()
            })

        inFlightFetches.set(next.url, promise)
    }
}

/**
 * Returns the in-memory blob URL for a previously preloaded image if available,
 * otherwise returns the original URL unchanged.
 */
export function getCachedImageUrl(url: string | null | undefined): string {
    if (!url) return ''
    const cached = blobUrlCache.get(url)
    if (cached) {
        touchLru(blobUrlCache, url, cached)
        return cached
    }
    return url
}

/**
 * Preloads an image into the bounded blob URL cache using a concurrency-limited
 * priority queue so background preloads never starve API requests on TV browsers.
 */
export function preloadImage(
    url: string | null | undefined,
    options?: { priority?: PreloadPriority }
): Promise<void> {
    if (!url || url.startsWith('blob:') || url.startsWith('data:')) {
        return Promise.resolve()
    }

    const priority = options?.priority ?? 'low'

    const cachedBlob = blobUrlCache.get(url)
    if (cachedBlob) {
        touchLru(blobUrlCache, url, cachedBlob)
        retainDecodedImage(url, cachedBlob)
        return Promise.resolve()
    }

    const existingFetch = inFlightFetches.get(url)
    if (existingFetch) {
        return existingFetch
    }

    if (queuedUrls.has(url)) {
        if (priority === 'high') {
            const idx = pendingQueue.findIndex((item) => item.url === url)
            if (idx > 0) {
                const [item] = pendingQueue.splice(idx, 1)
                item.priority = 'high'
                pendingQueue.unshift(item)
                pumpQueue()
            }
        }
        return Promise.resolve()
    }

    return new Promise<void>((resolve) => {
        queuedUrls.add(url)
        const item: QueueItem = { url, priority, resolve }
        if (priority === 'high') {
            pendingQueue.unshift(item)
        } else {
            pendingQueue.push(item)
        }
        pumpQueue()
    })
}

export function preloadImages(
    urls: Array<string | null | undefined>,
    options?: { priority?: PreloadPriority }
): void {
    for (const url of urls) {
        if (url) {
            void preloadImage(url, options)
        }
    }
}
