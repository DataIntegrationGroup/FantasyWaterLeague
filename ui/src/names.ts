const SMALL = new Set(['at', 'from', 'in', 'of', 'on', 'the', 'and', 'to', 'de', 'del', 'near'])
const WHOLE: Record<string, string> = {
  nr: 'near',
  abv: 'above',
  ab: 'above',
  bl: 'below',
  blw: 'below',
  r: 'River',
  ck: 'Creek',
  cr: 'Creek',
  albq: 'Albuquerque',
  div: 'Diversion',
  mdl: 'Middle',
  mtn: 'Mountain',
  rd: 'Road',
  us: 'US',
  w: 'West',
  hwy: 'Highway',
  brd: 'Bridge',
  ft: 'Fort',
  res: 'Reservoir',
}
const LOWER = new Set(['above', 'below'])

/**
 * USGS names are all capitals and full of abbreviations: "PECOS R ABV CANON DEL UTA NR
 * COLONIAS, NM" is the Pecos River above Canon del Uta near Colonias. Other names, and
 * names with codes in them such as well numbers, stay as they are.
 */
export function readableName(name: string): string {
  if (/[a-z]/.test(name) || /[^\s\d,]\d|\d[^\s\d,]/.test(name)) return name
  return name
    .replace(/,?\s*(N\.?\s*M\.?|N\.?\s*MEX\.?)\s*$/, '')
    .replace(/,(?=\S)/g, ', ')
    .split(/\s+/)
    .map((word, index) => {
      const lower = word.toLowerCase()
      const bare = lower.replace(/[.,]+$/, '')
      const plain = WHOLE[bare] ?? lower
      if (index > 0 && (SMALL.has(plain) || LOWER.has(plain))) return plain
      const ending = WHOLE[bare] && lower.endsWith(',') ? ',' : ''
      return (
        plain
          .replace(/(^|[-(/])(\p{L})/gu, (letters) => letters.toUpperCase())
          .replace(/^Mc\p{L}/u, (start) => `Mc${start[2].toUpperCase()}`) + ending
      )
    })
    .join(' ')
}
