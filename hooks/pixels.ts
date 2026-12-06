// Colours, and the terminal's pixel conductor drawn as half-block text: each
// character is one pixel wide and two tall (▀ top, ▄ bottom, █ both). Other
// surfaces space lines apart, so they draw no pixel art. Pure, no `$`.

export const ORANGE = '#D97757'

// `#` a pixel, `.` none. Six rows draw as three lines.
const CONDUCTOR_A = [
  '....##....',
  '.########.',
  '##..##..##',
  '##########',
  '##########',
  '.#.#..#.#.',
]
const CONDUCTOR_B = [
  '...##.....',
  '.########.',
  '##..##..##',
  '##########',
  '##########',
  '.#.#..#.#.',
]

/** Rows two by two into half-block characters. */
export const halfBlocks = (rows: string[]): string[] => {
  const lines: string[] = []
  for (let r = 0; r < rows.length; r += 2) {
    const top = rows[r] ?? ''
    const bottom = rows[r + 1] ?? ''
    let line = ''
    for (let c = 0; c < Math.max(top.length, bottom.length); c++) {
      const isTop = top[c] === '#'
      const isBottom = bottom[c] === '#'
      line += isTop && isBottom ? '█' : isTop ? '▀' : isBottom ? '▄' : ' '
    }
    lines.push(line)
  }

  return lines
}

/** The conductor's three lines for this tick: its antenna sways while busy, and it blinks. */
export const conductorLines = (tick: number, isBusy: boolean): string[] => {
  const rows = isBusy && tick % 2 === 1 ? CONDUCTOR_B : CONDUCTOR_A

  return halfBlocks(tick % 5 === 4 ? rows.map((r, i) => (i === 2 ? '##########' : r)) : rows)
}

/** One colour per model family, as the legend in agent views does. */
export const modelColor = (model: string | undefined): string => {
  const m = (model ?? '').toLowerCase()

  return m.includes('opus') ? ORANGE : m.includes('sonnet') ? DS_SAGE : m.includes('haiku') ? DS_SUCCESS : m.includes('fable') ? DS_ACCENT : DS_TEXT_MUTED
}

// The dev-spirit.com palette (design-system/tokens/tokens.css of the site).
/** surface: the page background. */
export const DS_SURFACE = '#292929'
/** surface-raised: cards and panels. */
export const DS_RAISED = '#343332'
/** text: headlines and main text. */
export const DS_TEXT = '#F4F1EE'
/** text-muted: small labels. */
export const DS_TEXT_MUTED = '#B5B1AD'
/** accent: the peach brand colour. */
export const DS_ACCENT = '#E5A795'
/** demo-bar: the sage of the site's small drawings. */
export const DS_SAGE = '#9CA99A'
/** demo-success. */
export const DS_SUCCESS = '#C6DBBD'
