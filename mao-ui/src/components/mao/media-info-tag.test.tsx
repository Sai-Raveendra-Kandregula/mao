import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vite-plus/test'
import { MediaInfoTagList, RenderMediaInfoTag } from './media-info-tag'

describe('RenderMediaInfoTag', () => {
  it('renders combined Dolby Vision + Dolby Atmos logo when hasAtmos is true and suppresses standalone Atmos when hasDovi is true', () => {
    const { container } = render(
      <>
        <RenderMediaInfoTag tag="Dolby Vision" hasAtmos={true} />
        <RenderMediaInfoTag tag="Dolby Atmos" hasDovi={true} />
      </>
    )

    expect(screen.getByAltText('Dolby Vision · Dolby Atmos')).toHaveAttribute(
      'src',
      '/assets/mediainfo/do.vi.atmos.png'
    )
    expect(container.querySelectorAll('img')).toHaveLength(1)
  })

  it('renders standalone Dolby Vision, Atmos, DTS:X, DTS-HD MA, DTS-HD, DD+, and DD images', () => {
    render(
      <>
        <RenderMediaInfoTag tag="Dolby Vision" hasAtmos={false} />
        <RenderMediaInfoTag tag="Atmos" hasDovi={false} />
        <RenderMediaInfoTag tag="DTS:X" />
        <RenderMediaInfoTag tag="DTS-HD MA" />
        <RenderMediaInfoTag tag="DTS-HD" />
        <RenderMediaInfoTag tag="DD+" />
        <RenderMediaInfoTag tag="DD" />
      </>
    )

    expect(screen.getByAltText('Dolby Vision')).toHaveAttribute('src', '/assets/mediainfo/dovi.png')
    expect(screen.getByAltText('Dolby Atmos')).toHaveAttribute('src', '/assets/mediainfo/do.atmos.png')
    expect(screen.getByAltText('DTS:X')).toHaveAttribute('src', '/assets/mediainfo/dts-x.png')
    expect(screen.getByAltText('DTS-HD Master Audio')).toHaveAttribute(
      'src',
      '/assets/mediainfo/DTS-HD-MA.svg'
    )
    expect(screen.getByAltText('DTS-HD')).toHaveAttribute('src', '/assets/mediainfo/dts-hd.png')
    expect(screen.getByAltText('Dolby Digital Plus')).toHaveAttribute('src', '/assets/mediainfo/ddp.png')
    expect(screen.getByAltText('Dolby Digital')).toHaveAttribute('src', '/assets/mediainfo/dd.png')
  })

  it('falls back to outlined text badge for generic tags and renders IMAX/HDR10+ logos', () => {
    render(
      <>
        <RenderMediaInfoTag tag="4K UHD" />
        <RenderMediaInfoTag tag="HDR10" />
        <RenderMediaInfoTag tag="IMAX" />
        <RenderMediaInfoTag tag="HDR10+" />
      </>
    )
    expect(screen.getByText('4K')).toBeInTheDocument()
    expect(screen.getByText('HDR')).toBeInTheDocument()
    expect(screen.getByAltText('IMAX')).toHaveAttribute('src', '/assets/mediainfo/imax.png')
    expect(screen.getByAltText('HDR10+')).toHaveAttribute('src', '/assets/mediainfo/hdr10plus.png')
  })

  it('MediaInfoTagList deduplicates redundant HDR/audio/channel tags', () => {
    const { container } = render(
      <MediaInfoTagList
        tags={[
          '4K UHD',
          'Dolby Vision',
          'HDR10',
          'HDR',
          'Dolby Atmos',
          'Atmos',
          'DTS-HD MA',
          'DTS-HD',
          'DTS',
          'DD',
          '5.1',
          '7.1',
        ]}
      />
    )
    expect(screen.getByText('4K')).toBeInTheDocument()
    expect(screen.getByAltText('Dolby Vision · Dolby Atmos')).toBeInTheDocument()
    expect(screen.queryByText('HDR')).not.toBeInTheDocument()
    expect(screen.queryByText('5.1')).not.toBeInTheDocument()
    expect(screen.queryByText('DD')).not.toBeInTheDocument()
    expect(container.querySelectorAll('img')).toHaveLength(2)
  })
})
