import { describe, expect, it } from 'vitest'
import { fitDepths, ticksFor } from '@/components/well/ground'
import { depthAt, type Level, momentsOf } from '@/components/well/record'

const level = (year: number, depth: number): Level => ({ at: Date.UTC(year, 5, 15), depth })

describe('depthAt', () => {
  const levels = [level(2000, 10), level(2010, 20), level(2012, 14)]

  it('gives each measurement, and a straight line between them', () => {
    for (const { at, depth } of levels) expect(depthAt(levels, at)).toBe(depth)
    expect(depthAt(levels, (levels[0].at + levels[1].at) / 2)).toBeCloseTo(15)
  })

  it('holds still before the first and after the last', () => {
    expect(depthAt(levels, 0)).toBe(10)
    expect(depthAt(levels, Date.UTC(2030, 0, 1))).toBe(14)
  })
})

describe('momentsOf', () => {
  it('finds the extremes and the fastest changes, in order', () => {
    const levels = [
      level(1980, 20),
      level(1990, 12),
      level(2000, 14),
      level(2004, 40),
      level(2012, 50),
      level(2020, 45),
    ]
    const moments = momentsOf(levels)
    expect(moments.map(({ title }) => title)).toEqual([
      'First measured',
      'Highest water on record',
      'Fell 26.0 feet',
      'Lowest water on record',
      'Latest measurement',
    ])
    expect(moments[2].text).toBe('in about 4 years, by June 2004')
  })
})

describe('fitDepths', () => {
  it('shows a shallow well whole', () => {
    const depths = fitDepths([5, 10], 14, 400)
    expect(depths.breaks).toEqual([])
    expect(depths.from).toBe(0)
    expect(depths.end).toBeCloseTo(depths.y(14))
  })

  it('cuts out the ground above and below the water of a deep one', () => {
    const depths = fitDepths([344, 362], 575, 400)
    expect(depths.breaks).toHaveLength(2)
    expect(depths.y(344)).toBeGreaterThan(depths.top)
    expect(depths.y(362)).toBeLessThan(depths.bottom)
    expect(ticksFor(depths)).toContain(350)
  })

  it('has no bottom when nobody recorded one, or it makes no sense', () => {
    expect(fitDepths([5, 10], null, 400).end).toBeNull()
    expect(fitDepths([5, 10], 8, 400).end).toBeNull()
  })
})
