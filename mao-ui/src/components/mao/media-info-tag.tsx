import { Fragment } from 'react'
import { cn } from 'cn'

export function RenderMediaInfoTag({
    tag,
    hasAtmos = false,
    hasDovi = false,
    className,
}: {
    tag: string
    hasAtmos?: boolean
    hasDovi?: boolean
    className?: string
}) {
    const lower = tag.toLowerCase()

    if (lower === 'dolby vision') {
        if (hasAtmos) {
            return (
                <img
                    src="/assets/mediainfo/do.vi.atmos.png"
                    alt="Dolby Vision · Dolby Atmos"
                    className={cn('h-6 w-auto object-contain brightness-0 invert', className)}
                />
            )
        }
        return (
            <img
                src="/assets/mediainfo/dovi.png"
                alt="Dolby Vision"
                className={cn('h-6 w-auto object-contain brightness-0 invert', className)}
            />
        )
    }

    if (lower.includes('atmos')) {
        if (hasDovi) return null
        return (
            <img
                src="/assets/mediainfo/do.atmos.png"
                alt="Dolby Atmos"
                className={cn('h-6 w-auto object-contain brightness-0 invert', className)}
            />
        )
    }

    if (lower === 'dts:x' || lower === 'dtsx') {
        return (
            <img
                src="/assets/mediainfo/dts-x.png"
                alt="DTS:X"
                className={cn('h-5 w-auto object-contain brightness-0 invert', className)}
            />
        )
    }

    if (lower === 'dts-hd ma') {
        return (
            <img
                src="/assets/mediainfo/DTS-HD-MA.svg"
                alt="DTS-HD Master Audio"
                className={cn('h-8 w-auto object-contain brightness-0 invert', className)}
            />
        )
    }

    if (lower === 'dts-hd') {
        return (
            <span className={cn('inline-flex h-8 items-center overflow-hidden', className)}>
                <img
                    src="/assets/mediainfo/dts-hd.png"
                    alt={tag}
                    className="h-32 w-auto max-w-none object-contain brightness-0 invert"
                />
            </span>
        )
    }

    if (lower === 'dd+' || lower === 'dolby digital plus') {
        return (
            <img
                src="/assets/mediainfo/ddp.png"
                alt="Dolby Digital Plus"
                className={cn('h-5 w-auto object-contain brightness-0 invert', className)}
            />
        )
    }

    if (lower === 'dd' || lower === 'dolby digital') {
        return (
            <img
                src="/assets/mediainfo/dd.png"
                alt="Dolby Digital"
                className={cn('h-6 w-auto object-contain brightness-0 invert', className)}
            />
        )
    }

    if (lower === 'imax') {
        return (
            <img
                src="/assets/mediainfo/imax.png"
                alt="IMAX"
                className={cn('h-4 w-auto object-contain brightness-0 invert', className)}
            />
        )
    }

    if (lower === 'hdr10+') {
        return (
            <img
                src="/assets/mediainfo/hdr10plus.png"
                alt="HDR10+"
                className={cn('h-5 w-auto object-contain brightness-0 invert', className)}
            />
        )
    }

    const displayLabel =
        tag === '4K UHD' ? '4K' : tag === 'HDR10' ? 'HDR' : tag

    return (
        <span
            className={cn(
                'rounded-sm border border-foreground/70 px-2 py-px text-sm font-semibold text-foreground',
                className
            )}
        >
            {displayLabel}
        </span>
    )
}

export function MediaInfoTagList({ tags }: { tags?: string[] }) {
    if (!tags || tags.length === 0) return null

    const hasDovi = tags.some((t) => t.toLowerCase() === 'dolby vision')
    const hasAtmos = tags.some((t) => t.toLowerCase().includes('atmos'))
    const hasDtsHd = tags.some((t) => {
        const lower = t.toLowerCase()
        return lower === 'dts-hd' || lower === 'dts-hd ma'
    })
    const hasDtsX = tags.some((t) => {
        const lower = t.toLowerCase()
        return lower.includes('dts:x') || lower === 'dtsx'
    })
    const hasHiResOrDdp =
        hasAtmos ||
        hasDtsX ||
        hasDtsHd ||
        tags.some((t) => {
            const lower = t.toLowerCase()
            return lower === 'dd+' || lower === 'dolby digital plus' || lower === 'truehd'
        })
    const has71 = tags.includes('7.1')
    const hasHdr10Plus = tags.some((t) => t.toLowerCase() === 'hdr10+')
    const hasHdr10 = tags.some((t) => t.toLowerCase() === 'hdr10')

    let renderedAtmos = false
    let renderedDtsHd = false

    const visibleTags = tags.filter((t) => {
        const lower = t.toLowerCase()
        if (hasDovi && (lower === 'hdr10' || lower === 'hdr')) return false
        if (hasHdr10Plus && (lower === 'hdr10' || lower === 'hdr')) return false
        if (hasHdr10 && lower === 'hdr') return false
        if (hasDtsHd && lower === 'dts') return false
        if (hasHiResOrDdp && (lower === 'dd' || lower === 'dolby digital')) return false
        if (hasHiResOrDdp && t === '5.1') return false
        if (has71 && t === '5.1') return false
        if (lower.includes('atmos')) {
            if (hasDovi || renderedAtmos) return false
            renderedAtmos = true
        }
        if (lower === 'dts-hd' || lower === 'dts-hd ma') {
            if (renderedDtsHd) return false
            renderedDtsHd = true
        }
        return true
    })

    return (
        <>
            {visibleTags.map((tag) => (
                <Fragment key={tag}>
                    <RenderMediaInfoTag tag={tag} hasDovi={hasDovi} hasAtmos={hasAtmos} />
                </Fragment>
            ))}
        </>
    )
}
