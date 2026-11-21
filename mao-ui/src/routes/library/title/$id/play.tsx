import { createFileRoute } from '@tanstack/react-router'
import { useHeaderContext } from '../../../../context/header'
import { useEffect, useState } from 'react'
import { useTitleContext } from '../../../../context/title'
import { Button } from '#components/ui/button'
import { ArrowLeft, Check, Play } from 'lucide-react'
import { Input } from '#components/ui/input'
import { LinkButton } from '#components/linkbutton'
import { cn } from 'cn'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '#components/ui/dialog'
import { Slider } from '#components/ui/slider'

export const Route = createFileRoute('/library/title/$id/play')({
  component: RouteComponent,
})

function RouteComponent() {
  const { setType } = useHeaderContext()
  const { movieInfo } = useTitleContext()

  const [mouseMoved, setMouseMoved] = useState(true)
  const [mouseMoveCounter, setMouseMoveCounter] = useState(0)
  const [selectedAudio, setSelectedAudio] = useState(movieInfo.data?.media_files && movieInfo.data?.media_files[0].audio_codec.at(0))
  const [selectedSubtitle, setSelectedSubtitle] = useState(movieInfo.data?.media_files && movieInfo.data?.media_files[0].subtitle_tracks?.at(0))

  useEffect(() => {
    setType('hidden')
    return () => {
      setType()
    }
  }, [setType])


  useEffect(() => {
    const timerId = setTimeout(() => {
      setMouseMoved(false)
    }, 5000)

    return () => {
      clearTimeout(timerId)
    }
  }, [mouseMoved, mouseMoveCounter])

  return <div className='relative w-screen h-screen bg-black/50' onMouseMove={() => {
    setMouseMoveCounter(v => v + 1)
    setMouseMoved(true)
  }}>
    <div className={cn('fixed top-0 w-full h-full transition-opacity', mouseMoved ? "opacity-100" : "opacity-0")}>
      <div className='fixed w-full h-[35vh] top-0 bg-linear-to-b from-black to-transparent py-12 px-24'>
        <div className='flex items-center justify-between gap-6'>
          <div className='flex items-center justify-start gap-3'>
            <LinkButton size={'icon-lg'} variant={'ghost'} to='..' ><ArrowLeft /></LinkButton>
            <h1 className='font-bold text-3xl'>
              {movieInfo.data?.title}
            </h1>
          </div>
        </div>
      </div>
      <div className='fixed w-full h-[35vh] bottom-0 bg-linear-to-t from-black to-transparent grid grid-rows-[1fr_auto]'>
        <div className='row-start-2 py-12 px-24 grid grid-rows-[1fr_auto] gap-6'>
          <div className='grid grid-cols-[auto_1fr_auto] gap-6 items-center'>
            <Button size={'icon-lg'} variant={'ghost'} ><Play className='fill-current' /></Button>
            <Slider defaultValue={0} max={(movieInfo.data?.runtime || 0) * 60} />
            <span>00:00:00</span>
          </div>
          <div className='flex gap-3 items-center justify-center'>
            <Dialog>
              <DialogTrigger render={
                <Button>
                  Audio: {selectedAudio?.codec ? `${selectedAudio?.codec} ${selectedAudio?.channels}`.trim() : 'No Audio Available'}
                </Button>
              } />
              <DialogContent className={'max-h-160 min-w-120'}>
                <DialogHeader>
                  <DialogTitle>Audio Tracks</DialogTitle>
                </DialogHeader>
                <div>
                  <div className='w-full grid grid-cols-1 gap-2 pt-3 h-min'>
                    {
                      movieInfo.data?.media_files && movieInfo.data?.media_files[0].audio_codec.map((a) => {
                        return (
                          <Button variant={'ghost'} size={"list-item"} autoFocus={selectedAudio === a} onClick={()=> {
                            setSelectedAudio(a)
                          }}>
                            {selectedAudio === a && <Check />} {a.codec} {a.channels}
                          </Button>
                        )
                      })
                    }
                  </div>
                </div>
              </DialogContent>
            </Dialog>
            <Dialog>
              <DialogTrigger render={
                <Button>
                  Subtitles: {selectedSubtitle ? `${selectedSubtitle?.track_name || selectedSubtitle?.language || selectedSubtitle?.format}`.trim() : 'Off'}
                </Button>
              } />
              <DialogContent className={'max-h-160 min-w-120'}>
                <DialogHeader>
                  <DialogTitle>Subtitle Tracks</DialogTitle>
                </DialogHeader>
                <div>
                  <div className='w-full grid grid-cols-1 gap-2 pt-3 h-min'>
                    <Button
                      variant={'ghost'}
                      size={"list-item"}
                      autoFocus={!selectedSubtitle}
                      onClick={() => {
                        setSelectedSubtitle(undefined)
                      }}
                    >
                      {!selectedSubtitle && <Check />} Off
                    </Button>
                    {
                      movieInfo.data?.media_files && movieInfo.data?.media_files[0].subtitle_tracks?.map((s) => {
                        return (
                          <Button
                            key={s.id}
                            variant={'ghost'}
                            size={"list-item"}
                            autoFocus={selectedSubtitle === s}
                            onClick={() => {
                              setSelectedSubtitle(s)
                            }}
                          >
                            {selectedSubtitle === s && <Check />} {s.track_name || s.language || s.format} {s.is_sdh ? '(SDH)' : ''}
                          </Button>
                        )
                      })
                    }
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </div>
    </div>
  </div>
}
