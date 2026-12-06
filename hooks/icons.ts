// Subagent Zoo's own icons, in the DevSpirit style: 16×16 line drawings in
// the site's peach on its warm dark grey, with a small four-point spark as the brand mark.
// Problem states keep their warning colour so the meaning is not in shape
// alone. Drawn by surfaces that have `Svg` (as an image, not a web view); the
// terminal keeps its text marks. Pure, no `$`.
import type { Health } from './logic'
import { DS_ACCENT, DS_SAGE, DS_SUCCESS, DS_TEXT_MUTED } from './pixels'

const ATTENTION = DS_ACCENT
const RED = '#F87171'
const GREY = DS_TEXT_MUTED

/** A four-point spark centred on (x, y), radius r. */
const spark = (x: number, y: number, r: number, color: string): string =>
  `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z" fill="${color}" stroke="none"/>`

/** Text made safe inside SVG markup. */
// characters XML does not allow would make a whole drawing fail: dropped
export const xmlText = (text: string): string =>
  text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|\p{Cs}/gu, '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c] ?? c)

/** A `<title>`: the hover text where the surface draws the SVG interactive. */
export const titleTag = (title: string | undefined): string => (title ? `<title>${xmlText(title)}</title>` : '')

const svg = (body: string, color: string, title?: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><g>${titleTag(title)}<rect width="16" height="16" fill="#000" fill-opacity="0" stroke="none"/>${body}</g></svg>`

export type IconName =
  | Health
  | 'orchestrator'
  | 'Shell'
  | 'Files'
  | 'Search'
  | 'Web'
  | 'Agents'

const BODY: Record<IconName, { body: string; color: string }> = {
  // working: a ring with the spark inside
  ok: { body: `<circle cx="8" cy="8" r="6"/>${spark(8, 8, 3.6, DS_SAGE)}`, color: DS_SAGE },
  // done: a check with a spark at its tip
  done: { body: `<path d="M3 8.5l3 3 6-7"/>${spark(13.2, 2.8, 2.2, DS_SUCCESS)}`, color: DS_SUCCESS },
  // waiting: a dashed ring
  waiting: { body: `<circle cx="8" cy="8" r="6" stroke-dasharray="2.5 2.5"/>`, color: DS_SAGE },
  // needs you: a speech bubble with a question
  'needs-you': {
    body: `<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/><path d="M6.8 5.6a1.3 1.3 0 1 1 1.7 1.3c-.4.2-.5.4-.5.8"/><circle cx="8" cy="9" r=".4" fill="${ATTENTION}"/>`,
    color: ATTENTION,
  },
  // looping: a circular arrow
  looping: { body: `<path d="M12.5 8a4.5 4.5 0 1 1-1.3-3.2"/><path d="M12 2.5v2.8H9.2"/>`, color: ATTENTION },
  // stuck: a warning triangle
  stuck: { body: `<path d="M8 2.5l6 10.5H2z"/><path d="M8 6.5v3"/><circle cx="8" cy="11.3" r=".4" fill="${ATTENTION}"/>`, color: ATTENTION },
  // no activity: a ring with a flat line
  zombie: { body: `<circle cx="8" cy="8" r="6"/><path d="M5 8h6"/>`, color: RED },
  // failed: a cross in a ring
  failed: { body: `<circle cx="8" cy="8" r="6"/><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4"/>`, color: RED },
  // stopped: a square
  killed: { body: `<rect x="4" y="4" width="8" height="8" rx="1.5"/>`, color: GREY },
  // the orchestrator: a big spark with two small ones
  orchestrator: {
    body: `${spark(7, 9, 5, DS_ACCENT)}${spark(13, 3.5, 2, DS_ACCENT)}${spark(13.5, 12.5, 1.3, DS_ACCENT)}`,
    color: DS_ACCENT,
  },
  // stations
  Shell: { body: `<rect x="1.8" y="2.8" width="12.4" height="10.4" rx="2"/><path d="M4.5 6.5l2 1.5-2 1.5M8 10h3.5"/>`, color: DS_ACCENT },
  Files: { body: `<path d="M4 1.8h5l3 3v9.4H4z"/><path d="M9 1.8v3h3M6 8.5h4M6 11h4"/>`, color: DS_ACCENT },
  Search: { body: `<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2l3.5 3.5"/>`, color: DS_ACCENT },
  Web: { body: `<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12"/>`, color: DS_ACCENT },
  Agents: {
    body: `<circle cx="8" cy="3.5" r="1.8"/><circle cx="3.5" cy="12.5" r="1.8"/><circle cx="12.5" cy="12.5" r="1.8"/><path d="M8 5.3v2.7M8 8L4.5 11M8 8l3.5 3"/>`,
    color: DS_ACCENT,
  },
}

/** The icon's SVG document. */
export const iconSvg = (name: IconName, title?: string): string => svg(BODY[name].body, BODY[name].color, title)

/** A small "i" in a ring: hover it for what the item next to it means. */
export const infoSvg = (title: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16"><g>${titleTag(title)}<rect width="16" height="16" fill="#000" fill-opacity="0"/><circle cx="8" cy="8" r="6.5" fill="none" stroke="${GREY}" stroke-width="1.2"/><circle cx="8" cy="5" r="1" fill="${GREY}"/><path d="M8 7.5v4" stroke="${GREY}" stroke-width="1.4" stroke-linecap="round"/></g></svg>`

/** What the icon says, for a reader that cannot see it. */
export const ICON_ALT: Record<IconName, string> = {
  ok: 'working',
  done: 'done',
  waiting: 'waiting',
  'needs-you': 'needs you',
  looping: 'looping',
  stuck: 'stuck',
  zombie: 'no activity',
  failed: 'failed',
  killed: 'stopped',
  orchestrator: 'orchestrator',
  Shell: 'shell',
  Files: 'files',
  Search: 'search',
  Web: 'web',
  Agents: 'agents',
}

/** A small text badge, like `2 ✕`, whose hover text says more. */
export const badgeSvg = (text: string, color: string, title: string): string => {
  const width = Math.round(text.length * 7.2 + 10)

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 18" width="${width}" height="18"><g>${titleTag(title)}<rect x=".5" y=".5" width="${width - 1}" height="17" rx="4" fill="#000" fill-opacity="0" stroke="${color}" stroke-opacity=".5"/><text x="${width / 2}" y="13" text-anchor="middle" font-size="12" font-family="system-ui,-apple-system,sans-serif" fill="${color}">${xmlText(text)}</text></g></svg>`
}
