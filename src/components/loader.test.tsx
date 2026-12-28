import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { Loader } from './Loader'
import { Spinner } from './ui'

it('every screen shows the same loading sign: no other spinning wheels and no three dots anywhere (a song has its own ring)', () => {
  const files = (readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.(tsx|css)$/.test(f) && !/\.test\.tsx$/.test(f))
  expect(files.length).toBeGreaterThan(100)
  expect(files.filter((f) => /animate-spin|animate-bounce|Loader2|LoaderCircle|LoaderPinwheel|thinking-dot|buffer-spin/.test(readFileSync(`src/${f}`, 'utf8')))).toEqual([])
})
it('says what is loading, and falls back to the simple drops where the energy can’t be drawn', () => {
  const { container, getByRole } = render(<><Spinner label="Loading game…" /><Loader size={40} /></>)
  expect(getByRole('status').textContent).toBe('Loading game…'); expect(container.querySelectorAll('.loader')).toHaveLength(2); expect(container.querySelectorAll('.loader i')).toHaveLength(4)
})
