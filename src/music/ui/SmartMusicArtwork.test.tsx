import { fireEvent, render } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { describe, expect, it } from 'vitest'
import { SmartMusicArtwork } from './SmartMusicArtwork'

const URL_A = 'https://upload.wikimedia.org/poster.jpg'

describe('SmartMusicArtwork', () => {
  it('shows a poster that finishes loading before the first effects run', () => {
    // a picture already saved on the device can fire `load` straight after it is put on the page
    function Row() {
      useLayoutEffect(() => { fireEvent.load(document.querySelector('img')!) }, [])
      return <SmartMusicArtwork url={URL_A} focal={{ x: 0.5, y: 0.5 }} className="poster" />
    }
    const { container } = render(<Row />)
    const img = container.querySelector('img')!
    expect(img.className).toContain('opacity-100')
    expect(img.className).not.toContain('opacity-0')
  })
})
