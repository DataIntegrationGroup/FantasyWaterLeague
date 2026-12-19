import { describe, expect, it } from 'vitest'
import { readableName } from './names'

describe('readableName', () => {
  it.each([
    ['RIO GRANDE AT EMBUDO, NM', 'Rio Grande at Embudo'],
    ['PECOS R ABV CANON DEL UTA NR COLONIAS, NM', 'Pecos River above Canon del Uta near Colonias'],
    ['CONCHAS LAKE AT CONCHAS DAM N. MEX.', 'Conchas Lake at Conchas Dam'],
    [
      'PECOS RIVER BELOW TAIBAN CREEK NEAR FORT SUMNER,NM',
      'Pecos River below Taiban Creek near Fort Sumner',
    ],
    ['PECOS R AT DAMSITE 3 NR CARLSBAD, NM', 'Pecos River at Damsite 3 near Carlsbad'],
    ['MBOWN-36 - 23S.01E.23.244D (LC-3D)', 'MBOWN-36 - 23S.01E.23.244D (LC-3D)'],
    ['Corrales 0.8 ESE', 'Corrales 0.8 ESE'],
  ])('%s', (name, readable) => {
    expect(readableName(name)).toBe(readable)
  })
})
