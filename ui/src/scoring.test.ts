import { expect, it } from 'vitest'
import { EXAMPLE, pointsFor, runningPoints } from '@/scoring'

it('explains scores the way the API gives them', () => {
  expect(pointsFor('stream_gauge', 4, 5)).toBe(25)
  expect(pointsFor('stream_gauge', 0.5, 0.75)).toBe(25)
  expect(pointsFor('stream_gauge', 4, 3)).toBe(0)
  expect(pointsFor('stream_gauge', 2, 8)).toBe(100)
  expect(pointsFor('groundwater_well', 60, 54)).toBe(10)
  expect(pointsFor('rain_gauge', 0, 1.5)).toBe(15)
  // What the API scored that week.
  expect(runningPoints(EXAMPLE.first, EXAMPLE.steps).at(-1)).toBeCloseTo(44.83, 2)
})
