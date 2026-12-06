// What to look at while you wait: the run timeline, changed files, burn rate,
// and a recap of what happened while the pane was out of sight. Pure, no `$`.
import type { AgentView, BurnSample, RunSummary, Seen, Step, Touch } from '../types'
import type { Health } from './logic'
import { elapsed, isLive, safeText, sparkline } from './logic'
import { DS_SUCCESS, DS_TEXT_MUTED, DS_ACCENT } from './pixels'
import { titleTag, xmlText as xml } from './icons'
import { FLUENT_ANIMALS, FLUENT_FACES, FLUENT_SIZE } from './fluent'

const RED = '#F87171'
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const lines = (text: string): number => (text === '' ? 0 : text.split('\n').length)

// ── Changed files ────────────────────────────────────────────────────────────

/** Lines a write call adds and removes, read from its input. */
export const changeOf = (tool: string, input: Record<string, unknown>): { added: number; removed: number } | undefined => {
  if (tool === 'Edit') {
    return { added: lines(str(input.new_string)), removed: lines(str(input.old_string)) }
  }
  if (tool === 'MultiEdit' && Array.isArray(input.edits)) {
    return (input.edits as Record<string, unknown>[]).reduce<{ added: number; removed: number }>(
      (n, one) => ({ added: n.added + lines(str(one.new_string)), removed: n.removed + lines(str(one.old_string)) }),
      { added: 0, removed: 0 },
    )
  }
  if (tool === 'Write') {
    return { added: lines(str(input.content)), removed: 0 }
  }
  if (tool === 'NotebookEdit') {
    return { added: lines(str(input.new_source)), removed: 0 }
  }

  return undefined
}

/** Adds a call's touch to a loop's list: one entry per file, line counts summed. */
export const mergeTouch = (list: Touch[], touch: Touch, change?: { added: number; removed: number }): Touch[] => {
  const old = list.find(t => t.path === touch.path)
  const merged: Touch = {
    path: touch.path,
    isWrite: (old?.isWrite ?? false) || touch.isWrite,
    added: (old?.added ?? 0) + (change?.added ?? 0),
    removed: (old?.removed ?? 0) + (change?.removed ?? 0),
  }

  return [...list.filter(t => t.path !== touch.path), merged].slice(-100)
}

export type ChangedFile = { path: string; added: number; removed: number; by: string[] }

/** Every written file across the loops, biggest change first. */
export const changedFiles = (touched: Record<string, Touch[]>): ChangedFile[] => {
  const files: Record<string, ChangedFile> = {}
  for (const [loop, list] of Object.entries(touched)) {
    for (const t of list.filter(one => one.isWrite)) {
      const f = files[t.path] ?? { path: t.path, added: 0, removed: 0, by: [] }
      files[t.path] = {
        ...f,
        added: f.added + (t.added ?? 0),
        removed: f.removed + (t.removed ?? 0),
        by: f.by.includes(loop) ? f.by : [...f.by, loop],
      }
    }
  }

  // a file with no counted line (kept by an older version of this mod) says nothing: left out
  return Object.values(files)
    .filter(f => f.added + f.removed > 0)
    .sort((x, y) => y.added + y.removed - (x.added + x.removed))
}

// ── Burn rate ────────────────────────────────────────────────────────────────

export type Burn = { tokPerMin: number; usdPerHour: number; spark: string }

/** The run's pace over the last minute, from its totals sampled each poll. */
export const burnOf = (samples: BurnSample[], now: number): Burn | undefined => {
  const last = samples.at(-1)
  const recent = samples.find(s => s.at >= now - 60_000)
  const from = recent === last ? samples.at(-2) : recent
  if (!last || !from || last.at <= from.at) {
    return undefined
  }
  const dt = last.at - from.at

  return {
    tokPerMin: Math.max(0, ((last.tokens - from.tokens) / dt) * 60_000),
    usdPerHour: Math.max(0, ((last.usd - from.usd) / dt) * 3_600_000),
    spark: sparkline(samples.slice(-25).map(s => s.tokens)),
  }
}

/** An agent's average pace over its life. */
export const perMinute = (a: AgentView, now: number): number =>
  a.totalTokens / Math.max(1 / 6, ((a.endedAt ?? now) - a.startTime) / 60_000)

// ── While you were away ──────────────────────────────────────────────────────

/** Away this long or more before the recap shows. */
export const AWAY_MS = 30_000

/** The pane's sight, one check later: hidden now marks when it was last seen;
 *  shown again after a while away starts a recap from that moment. */
export const seenStep = (prev: Seen, isShown: boolean, now: number): Seen =>
  isShown && !prev.wasShown
    ? {
        wasShown: true,
        hiddenAt: prev.hiddenAt,
        recapSince: prev.hiddenAt !== undefined && now - prev.hiddenAt >= AWAY_MS ? prev.hiddenAt : prev.recapSince,
      }
    : !isShown && prev.wasShown
      ? { ...prev, wasShown: false, hiddenAt: now }
      : prev

export type Recap = { done: AgentView[]; failed: AgentView[]; needing: AgentView[]; started: number }

/** What changed since `since`: finished, failed, started, and what needs you now. */
export const recapOf = (agents: AgentView[], since: number, health: (a: AgentView) => Health): Recap => {
  const endedSince = agents.filter(a => a.endedAt !== undefined && a.endedAt > since)

  return {
    done: endedSince.filter(a => health(a) === 'done'),
    failed: endedSince.filter(a => ['failed', 'killed'].includes(health(a))),
    needing: agents.filter(a => health(a) === 'needs-you'),
    started: agents.filter(a => a.startTime > since).length,
  }
}

export const isRecapEmpty = (r: Recap): boolean =>
  r.done.length + r.failed.length + r.needing.length + r.started === 0

// ── Run timeline ─────────────────────────────────────────────────────────────

export type Bar = {
  id: string
  depth: number
  name: string
  color: string
  isLive: boolean
  start: number
  end: number
  ticks: { at: number; isError: boolean }[]
  /** Hover text for the bar. */
  title?: string
}

/** One bar per agent of the run, in tree order, with a tick per tool call. */
export const barsOf = (
  items: { agent: AgentView; depth: number }[],
  steps: Record<string, Step[]>,
  now: number,
  colorOf: (a: AgentView, state: Health) => string,
  health: (a: AgentView) => Health,
): Bar[] =>
  items.map(({ agent: a, depth }) => ({
    id: a.id,
    depth,
    name: a.description,
    color: colorOf(a, health(a)),
    isLive: isLive(a),
    start: a.startTime,
    end: a.endedAt ?? now,
    ticks: (steps[a.id] ?? []).map(s => ({ at: s.startedAt, isError: s.outcome === 'error' || s.outcome === 'denied' })),
  }))

/** The bar colour: the model's while live, then done, failed or stopped. */
export const barColor = (modelColor: string, state: Health): string =>
  state === 'done' ? DS_SUCCESS : state === 'failed' ? RED : state === 'killed' ? DS_TEXT_MUTED : modelColor

const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

const ROW = 18
const LABEL = 118
const FONT = 'font-family="system-ui,-apple-system,sans-serif"'

/** The timeline as an SVG document: names on the left, bars on a shared clock. */
export const timelineSvg = (bars: Bar[], from: number, to: number, width: number, cursor?: number): string => {
  const span = Math.max(1000, to - from)
  const plot = Math.max(60, width - LABEL - 8)
  const x = (t: number): number => LABEL + Math.min(plot, Math.max(0, ((t - from) / span) * plot))
  const height = bars.length * ROW + 16
  const anyLive = bars.some(b => b.isLive)
  const rows = bars.map((b, i) => {
    const y = i * ROW
    const x0 = x(b.start)
    const x1 = Math.max(x0 + 3, x(b.end))
    const ticks = b.ticks
      .filter(t => t.at >= b.start && t.at <= b.end)
      .map(t => `<rect x="${x(t.at).toFixed(1)}" y="${y + 5}" width="${t.isError ? 2 : 1}" height="8" fill="${t.isError ? RED : '#292929'}" opacity="${t.isError ? 1 : 0.55}"/>`)
      .join('')

    return (
      `<text x="${4 + b.depth * 10}" y="${y + 13}" font-size="11" ${FONT} fill="${b.isLive ? '#F4F1EE' : DS_TEXT_MUTED}">${xml(cut(b.name, 18 - b.depth * 2))}</text>` +
      `<g>${titleTag(b.title)}<rect x="0" y="${y}" width="${width}" height="${ROW}" fill="#000" fill-opacity="0"/>` +
      `<rect x="${x0.toFixed(1)}" y="${y + 5}" width="${(x1 - x0).toFixed(1)}" height="8" rx="2" fill="${b.color}" opacity="${b.isLive ? 1 : 0.7}"/>` +
      ticks +
      '</g>'
    )
  })
  const mark =
    cursor !== undefined
      ? `<line x1="${x(cursor).toFixed(1)}" y1="0" x2="${x(cursor).toFixed(1)}" y2="${bars.length * ROW}" stroke="#F4F1EE" stroke-width="1.5"/>`
      : ''
  const now = anyLive
    ? `<line x1="${x(to).toFixed(1)}" y1="0" x2="${x(to).toFixed(1)}" y2="${bars.length * ROW}" stroke="${DS_ACCENT}" stroke-width="1" stroke-dasharray="2 2"/>`
    : ''
  const axis =
    `<line x1="${LABEL}" y1="${bars.length * ROW + 2}" x2="${LABEL + plot}" y2="${bars.length * ROW + 2}" stroke="#555250" stroke-width="1"/>` +
    `<text x="${LABEL}" y="${height - 1}" font-size="9" ${FONT} fill="${DS_TEXT_MUTED}">0:00</text>` +
    `<text x="${LABEL + plot}" y="${height - 1}" font-size="9" ${FONT} fill="${DS_TEXT_MUTED}" text-anchor="end">${anyLive ? 'now ' : ''}${elapsed(span)}</text>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${rows.join('')}${now}${mark}${axis}</svg>`
}

/** One bar as text, for surfaces without Svg: `  ━━━━━━━╸   `. */
export const timelineText = (bar: Bar, from: number, to: number, width: number, cursor?: number): string => {
  const span = Math.max(1000, to - from)
  let line = ''
  for (let c = 0; c < width; c++) {
    const t0 = from + (c / width) * span
    const t1 = from + ((c + 1) / width) * span
    const isIn = bar.start < t1 && bar.end > t0
    const isTip = bar.isLive && bar.end > t0 && bar.end <= t1
    const isCursor = cursor !== undefined && cursor >= t0 && cursor < t1
    line += isCursor ? '│' : isTip ? '╸' : isIn ? '━' : ' '
  }

  return line
}

// ── Faces (an optional look) ─────────────────────────────────────────────────

const FACE_TEXT: Record<Health, string> = {
  ok: '(•‿•)',
  waiting: '(•_•)',
  'needs-you': '(°o°)?',
  looping: '(@_@)',
  stuck: '(-_-;)',
  zombie: '(-.-)z',
  failed: '(×_×)',
  killed: '(-_-)',
  done: '(^‿^)',
}

/** A face in text, for the terminal: it blinks now and then while working. */
export const faceText = (state: Health, tick: number): string => (state === 'ok' && tick % 5 === 4 ? '(-‿-)' : FACE_TEXT[state])

// The faces and animals are Microsoft's Fluent Emoji Flat drawings (MIT,
// licenses/fluent-emoji-LICENSE.txt), copied into fluent.ts by
// scripts/vendor-fluent.mjs. Motion lives in the drawing as CSS, so it runs
// without redrawing the pane: small, slow, ease-in-out, and it stops where the
// person asks for less motion. Names carry an `sw-` prefix so they cannot meet a
// host page's own. Values are on the drawings' 32-unit grid.
const MOTION = `<style>
.sw-a{transform-box:fill-box;transform-origin:center}
.sw-bob{animation:sw-bob 1.8s ease-in-out infinite}
.sw-slow{animation:sw-bob 3.2s ease-in-out infinite}
.sw-look{animation:sw-look 3.6s ease-in-out infinite}
.sw-wig{animation:sw-wig 1.4s ease-in-out infinite}
.sw-tilt{animation:sw-tilt 2.4s ease-in-out infinite}
.sw-sink{animation:sw-sink 3s ease-in-out infinite}
.sw-zz{animation:sw-zz 2.6s ease-out infinite}
.sw-pulse{animation:sw-pulse 1.6s ease-in-out infinite}
@keyframes sw-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-1.5px)}}
@keyframes sw-look{0%,35%,100%{transform:translateX(0)}45%,60%{transform:translateX(-1.5px)}70%,85%{transform:translateX(1.5px)}}
@keyframes sw-wig{0%,100%{transform:rotate(0)}25%{transform:rotate(-8deg)}75%{transform:rotate(8deg)}}
@keyframes sw-tilt{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(6deg)}}
@keyframes sw-sink{0%,100%{transform:translateY(0)}50%{transform:translateY(1px)}}
@keyframes sw-zz{0%{opacity:0;transform:translate(0,0)}35%{opacity:1}100%{opacity:0;transform:translate(3px,-5px)}}
@keyframes sw-pulse{0%,100%{opacity:1}50%{opacity:.45}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>`

/** How the whole drawing moves in each state. */
const MOVE: Record<Health, string> = {
  ok: 'sw-bob',
  waiting: 'sw-look',
  'needs-you': 'sw-wig',
  looping: 'sw-tilt',
  stuck: 'sw-sink',
  zombie: '',
  failed: '',
  killed: '',
  done: 'sw-slow',
}

const ZZ = `<text class="sw-a sw-zz" x="23" y="9" font-size="9" font-family="system-ui,sans-serif" font-weight="700" fill="#B5B1AD">z</text>`

const drawn = (body: string, state: Health, extra: string, title?: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${FLUENT_SIZE} ${FLUENT_SIZE}" width="16" height="16">${MOTION}<g>${titleTag(title)}<rect width="${FLUENT_SIZE}" height="${FLUENT_SIZE}" fill="#000" fill-opacity="0"/><g class="sw-a ${MOVE[state]}">${body}</g>${state === 'zombie' ? ZZ : ''}${extra}</g></svg>`

/** A face whose expression is the agent's state, moving a little by state. */
export const faceSvg = (state: Health, title?: string): string => drawn(FLUENT_FACES[state], state, '', title)

// ── Animals (another look) ───────────────────────────────────────────────────

/** Every animal an agent may get. */
export const ANIMALS: string[] = Object.keys(FLUENT_ANIMALS)

/** A small random-number source from a seed, so one run's draw is the same on every redraw. */
const seeded = (seed: number) => {
  let a = seed >>> 0

  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A run's animals: the list shuffled by the run's seed, dealt to agents in the order they started, so no two share one until all have been dealt. */
export const animalsFor = (ids: string[], seed: number): Record<string, string> => {
  const deck = [...ANIMALS]
  const next = seeded(seed)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j] ?? '', deck[i] ?? '']
  }

  return Object.fromEntries(ids.map((id, i) => [id, deck[i % deck.length] ?? 'cat']))
}

/** An animal for an agent outside the run on screen: the same one every time for that agent. */
export const animalOf = (id: string): string => {
  let n = 0
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0

  return ANIMALS[n % ANIMALS.length] ?? 'cat'
}

/** The animal, moving by state, with a dot in the state's colour at its corner: the animal itself does not change face. */
export const animalSvg = (animal: string, state: Health, stateColor: string, title?: string): string =>
  drawn(
    FLUENT_ANIMALS[animal] ?? FLUENT_ANIMALS.cat ?? '',
    state,
    `<circle class="sw-a${state === 'needs-you' ? ' sw-pulse' : ''}" cx="26.5" cy="26.5" r="4.6" fill="${stateColor}" stroke="#292929" stroke-width="2"/>`,
    title,
  )

const EYES: Record<Health, string> = {
  ok: '•', waiting: '•', 'needs-you': '°', looping: '@', stuck: '-', zombie: '-', failed: '×', killed: '-', done: '^',
}

/** An animal in text, for the terminal; the eyes by state, blinking now and then while working. */
export const animalText = (animal: string, state: Health, tick: number): string => {
  const e = state === 'ok' && tick % 5 === 4 ? '-' : EYES[state]
  const face = /cat|tiger|lion/.test(animal)
    ? `=${e}ω${e}=`
    : /fox|wolf/.test(animal)
      ? `>${e}ᆺ${e}<`
      : /rabbit|mouse/.test(animal)
        ? `(${e}ㅅ${e})`
        : /bear|panda|koala|raccoon|hamster/.test(animal)
          ? `ʕ${e}ᴥ${e}ʔ`
          : `(${e}ᴥ${e})`

  return face + (state === 'needs-you' ? '?' : state === 'zombie' ? 'z' : '')
}

// ── Replay ───────────────────────────────────────────────────────────────────

export type ReplayEvent = { agentId: string; step: Step }

/** Every tool call of the run, oldest first. */
export const eventsOf = (steps: Record<string, Step[]>, ids: string[], from: number): ReplayEvent[] =>
  ids
    .flatMap(agentId => (steps[agentId] ?? []).map(step => ({ agentId, step })))
    .filter(e => e.step.startedAt >= from - 1000)
    .sort((x, y) => x.step.startedAt - y.step.startedAt)

/** Who was alive at `at`, and the call each was on (or had just finished). */
export const momentOf = (agents: AgentView[], steps: Record<string, Step[]>, at: number): { agent: AgentView; step?: Step }[] =>
  agents
    .filter(a => a.startTime <= at && (a.endedAt === undefined || a.endedAt >= at))
    .map(agent => ({ agent, step: [...(steps[agent.id] ?? [])].reverse().find(s => s.startedAt <= at) }))

// ── Skills used ──────────────────────────────────────────────────────────────

/** The skills an agent loaded, from its tool calls and its own conversation. */
export const skillsOf = (steps: Step[] | undefined, logs: { kind: string; text: string }[] | undefined): string[] => {
  const names = [
    ...(steps ?? []).filter(s => s.tool === 'Skill').map(s => s.detail),
    ...(logs ?? []).filter(l => l.kind === 'tool').map(l => l.text),
  ]
    .filter(text => text.startsWith('skill '))
    .map(text => text.slice('skill '.length).trim())
    .filter(Boolean)

  return [...new Set(names)]
}

// ── Past runs ────────────────────────────────────────────────────────────────

/** A finished run in one line's worth of numbers. */
/** An agent type is a short name such as `Explore`; anything else (task text) is not kept. */
export const agentTypeOf = (type: unknown): string => (typeof type === 'string' && /^[A-Za-z0-9_:.-]{1,40}$/.test(type) ? type : '')

export const summaryOf = (agents: AgentView[], health: (a: AgentView) => Health, startedAt: number, endedAt: number): RunSummary => {
  const costliest = [...agents].sort((x, y) => (y.usd ?? 0) - (x.usd ?? 0) || y.totalTokens - x.totalTokens)[0]

  return {
    startedAt,
    endedAt,
    agents: agents.length,
    failed: agents.filter(a => ['failed', 'killed'].includes(health(a))).length,
    tokens: agents.reduce((n, a) => n + a.totalTokens, 0),
    usd: agents.reduce((n, a) => n + (a.usd ?? 0), 0),
    // the agent's type only (such as Explore), never its task text: nothing from the conversation is kept
    top: costliest ? agentTypeOf(costliest.type) : '',
  }
}

/** How long ago, in one short word: `now`, `5m`, `3h`, `2d`. */
export const ago = (ms: number): string => {
  const m = Math.floor(Math.max(0, ms) / 60_000)

  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`
}

// ── Why a call failed ────────────────────────────────────────────────────────

/** A call's outcome from what the tool answered, and why it failed: the error
 *  text the model read, or the reason it was denied (kept short). */
export const outcomeOf = (ran: unknown): { outcome: 'ok' | 'error' | 'denied'; error?: string } => {
  const answer = (ran ?? {}) as { deny?: string; isError?: boolean; text?: string }
  const short = (text: string): string => {
    const one = safeText(text.length > 20_000 ? text.slice(0, 20_000) : text).trim().replace(/\s+/g, ' ')

    return one.length > 300 ? `${one.slice(0, 299)}…` : one
  }

  return answer.deny !== undefined
    ? { outcome: 'denied', error: `denied: ${short(answer.deny)}` }
    : answer.isError
      ? { outcome: 'error', error: short(answer.text ?? '') || 'error' }
      : { outcome: 'ok' }
}
