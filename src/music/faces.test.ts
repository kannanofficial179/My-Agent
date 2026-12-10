/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { detectFaces, focalPoint, parseCascade, titleEnd } from './faces'

const face = (x: number, y: number, size = 60, score = 100) => ({ x, y, size, score })
/** A 2:3 poster, 320 × 480: the square can only move up or down. */
const at = (...faces: ReturnType<typeof face>[]) => focalPoint(faces, 320, 480)

describe('square cut around faces', () => {
  it('moves up for faces at the top and down for faces at the bottom', () => {
    expect(at(face(160, 60)).y).toBeLessThan(0.15)
    expect(at(face(160, 420)).y).toBeGreaterThan(0.85)
  })
  it('keeps the whole face, with room above it', () => {
    const f = face(160, 150, 100)
    const top = at(f).y * 160
    expect(top).toBeLessThanOrEqual(150 - 75); expect(top + 320).toBeGreaterThanOrEqual(200)
  })
  it('favours the bigger face when both can’t fit, and centres when there is none', () => {
    expect(at(face(160, 40, 40), face(160, 420, 110)).y).toBeGreaterThan(0.8)
    expect(at()).toEqual({ x: 0.5, y: 0.5 })
  })
  it('keeps the title too, reaching towards its end as far as the faces allow', () => {
    const f = [face(160, 240, 60)]
    expect(focalPoint(f, 320, 480, 'top').y).toBe(0)
    expect(focalPoint(f, 320, 480, 'bottom').y).toBe(1)
    const high = focalPoint([face(160, 100, 60)], 320, 480, 'bottom').y * 160
    expect(high).toBeLessThanOrEqual(100 - 45)                          // not past the face's hair
    expect(focalPoint([], 320, 480, 'top').y).toBe(0.25)
  })
  it('finds which end holds the lettering', () => {
    const poster = (from: number) => { const d = new Uint8ClampedArray(100 * 150 * 4); for (let y = from; y < from + 20; y++) for (let x = 20; x < 80; x += 2) d.set([250, 200, 0, 255], (y * 100 + x) * 4); return d }
    expect(titleEnd(poster(10), 100, 150)).toBe('top')
    expect(titleEnd(poster(120), 100, 150)).toBe('bottom')
    expect(titleEnd(new Uint8ClampedArray(100 * 150 * 4), 100, 150)).toBeUndefined()
  })
  it('reads the detector data, and sees no face in a blank picture', () => {
    const file = readFileSync('public/faces/facefinder.bin')
    const classify = parseCascade(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer)
    expect(detectFaces(new Uint8Array(160 * 240).fill(128), 160, 240, classify)).toEqual([])
  })
})
