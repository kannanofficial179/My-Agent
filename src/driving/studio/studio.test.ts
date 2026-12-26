import { existsSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cleanPrefs } from '../prefs'
import { canPaint, findVehicles, nameOf, ready, vehicle, VEHICLES } from './catalogue'
import { repaint } from './paint'

const ids = (o: Parameters<typeof findVehicles>[0]) => findVehicles(o).map((v) => v.id)
describe('the catalogue', () => {
  it('finds by brand, model and kind, however it is typed', () => {
    expect(ids({ text: 'fortuner' })).toEqual(['toyota-fortuner']); expect(ids({ text: 'BMW3' })).toContain('bmw-3-series'); expect(ids({ text: 'mahindra thar' })).toEqual(['mahindra-thar']); expect(ids({ text: 'zzz' })).toEqual([])
    expect(findVehicles({ category: 'pickup' }).every((v) => v.categories.includes('pickup'))).toBe(true)
  })
  it('lists cars with a picture before the rest, and favourites and recent ones as kept', () => {
    const l = findVehicles({}).map(ready); expect(l.lastIndexOf(true)).toBeLessThan(l.indexOf(false))
    expect(ids({ only: 'favourites', favourites: ['bmw-m4'] })).toEqual(['bmw-m4']); expect(ids({ only: 'recent', recent: ['kia-seltos', 'toyota-fortuner'] })).toEqual(['kia-seltos', 'toyota-fortuner'])
  })
  it('falls back to a drawing for a car it does not know', () => { expect(vehicle('no-such-car').drawn).toBe(true) })
  it('has four real cars, each seen from straight behind, with files, source and a licence that allows it', () => {
    const real = VEHICLES.filter((v) => v.asset); expect(real.map((v) => v.id).sort()).toEqual(['kia-seltos', 'mercedes-amg-gt', 'toyota-fortuner', 'toyota-land-cruiser'])
    for (const v of real) {
      const a = v.asset!; expect(a.view, nameOf(v)).toBe('Rear'); expect(canPaint(v)).toBe(true); expect(a.author).toBeTruthy(); expect(a.title).not.toContain('\ufffd'); expect(a.licence).toMatch(/^(CC0|CC BY(-SA)? \d)/); expect(a.source).toMatch(/^https:\/\/commons\.wikimedia\.org\//); expect(a.changes).toMatch(/mirrored/)
      for (const f of [a.file, a.mask!, a.thumb]) { const p = `public/vehicles/${f}`; expect(existsSync(p), p).toBe(true); expect(statSync(p).size).toBeLessThan(160_000) }
      expect(a.lights[0][0] + a.lights[1][0]).toBeCloseTo(1, 2)
    }
  })
})
describe('painting', () => {
  it('changes paint and nothing else, and keeps light and shade', () => {
    const px = new Uint8ClampedArray([200, 200, 200, 255, 100, 100, 100, 255, 90, 20, 20, 255]), mask = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255]); repaint(px, mask, '#c8141c')
    expect(px[0]).toBeGreaterThan(px[1] * 3); expect(px[4]).toBeGreaterThan(px[5]); expect(px[4]).toBeLessThan(px[0]); expect([...px.slice(8)]).toEqual([90, 20, 20, 255])
  })
})
describe('saved designs', () => {
  it('drops broken ones and repairs unknown values', () => {
    const p = cleanPrefs({ designs: [null, 5, { id: 'a', name: 'Mine', look: { vehicle: 'toyota-fortuner', colour: 'red; x', wheel: 'nope' }, made: 1, changed: 2 }] } as never)
    expect(p.designs).toHaveLength(1); expect(p.designs[0].look.vehicle).toBe('toyota-fortuner'); expect(p.designs[0].look.colour).toBe(''); expect(p.designs[0].look.wheel).not.toBe('nope')
  })
})
