// Pure helpers: no `$`, so tests can call them directly.
import type { AgentView, Step, Touch } from '../types'

export const MAIN = 'main'
export const LIVE = ['pending', 'running', 'waiting', 'idle']
const STUCK_TOKENS_MS = 60_000
const STUCK_TOOL_MS = 5 * 60_000
const ZOMBIE_MS = 10 * 60_000
const WRITE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']
const PATH_TOOLS = [...WRITE_TOOLS, 'Read']

export type Health = 'ok' | 'needs-you' | 'looping' | 'stuck' | 'zombie' | 'waiting' | 'failed' | 'killed' | 'done'

/** A person is asked when a permission ask has stood this long (auto mode answers faster). */
export const ASK_AFTER_MS = 2500
const LOOP_REPEATS = 4

export const isLive = (a: AgentView): boolean => LIVE.includes(a.status)

// Text from outside (agent names, commands, paths, errors, what agents say)
// is shown only after two passes:
// 1. clean: terminal escape codes, control characters and direction marks out,
//    so no text can repaint the terminal, break a drawing, or make a file name
//    read as another (a right-to-left override, as in "Trojan Source").
// 2. redact: keys, tokens and passwords out, so a command like
//    `curl -H "Authorization: Bearer …"` never shows its secret on screen.
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[PX^_][^\x1b]*(?:\x1b\\)?|\x1b[@-Z\\-_]/g
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g
const DIRECTION = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g
const LONE_SURROGATE = /\p{Cs}/gu

/** Text safe to draw: no escape codes, control characters or direction marks; tabs as spaces. */
export const clean = (text: string): string =>
  text.replace(ANSI, '').replace(/\t/g, ' ').replace(CONTROL, '').replace(DIRECTION, '').replace(LONE_SURROGATE, '')

const HIDDEN = '•••'
const SECRETS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, `[private key ${HIDDEN}]`],
  [/\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${HIDDEN}`],
  [/(:\/\/)[^\s/@:]+:[^\s/@]+@/g, `$1${HIDDEN}@`],
  [/\b(sk-(?:ant-|proj-)?)[A-Za-z0-9_-]{16,}/g, `$1${HIDDEN}`],
  [/\b(gh[pousr]_|github_pat_)[A-Za-z0-9_]{16,}/g, `$1${HIDDEN}`],
  [/\b(xox[abprs]-)[A-Za-z0-9-]{8,}/g, `$1${HIDDEN}`],
  [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/g, `$1${HIDDEN}`],
  [/\b(AIza)[0-9A-Za-z_-]{30,}/g, `$1${HIDDEN}`],
  [/\b(sk_live_|sk_test_|rk_live_|rk_test_|whsec_)[A-Za-z0-9]{8,}/g, `$1${HIDDEN}`],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, `jwt ${HIDDEN}`],
  [/\b([A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|PWD|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|AUTH|CREDENTIALS?)[A-Za-z0-9_]*)(\s*[=:]\s*)(?!(?:Bearer|Basic|Token)\s)("[^"]*"|'[^']*'|[^\s"'&;|]+)/gi, `$1$2${HIDDEN}`],
  [/(--?(?:password|passwd|pass|token|api-key|apikey|secret|auth|key|access-key|private-key)(?:=|\s+))("[^"]*"|'[^']*'|\S+)/gi, `$1${HIDDEN}`],
  [/(\bpassword\s*[=:]\s*|\bpwd\s*[=:]\s*)\S+/gi, `$1${HIDDEN}`],
]

/** Keys, tokens and passwords replaced with •••, so they never show on screen. */
export const redact = (text: string): string => SECRETS.reduce((t, [re, to]) => t.replace(re, to), text)

/** Outside text made safe to show: cleaned, then redacted. */
export const safeText = (text: string): string => redact(clean(text))

const clip = (raw: string, max: number): string => {
  const line = safeText(raw.length > 20_000 ? raw.slice(0, 20_000) : raw).split('\n')[0] ?? ''

  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** What a tool call is doing, in a few words, from its input. */
export const describeCall = (tool: string, input: Record<string, unknown>): string => {
  const path = str(input.file_path) || str(input.notebook_path) || str(input.path)
  const short = path ? path.split('/').slice(-2).join('/') : ''
  const byTool: Record<string, string> = {
    Read: `reading ${short}`,
    Edit: `editing ${short}`,
    MultiEdit: `editing ${short}`,
    Write: `writing ${short}`,
    NotebookEdit: `editing ${short}`,
    // The call's own plain-words description when it has one; the command otherwise.
    Bash: str(input.description) ? `running: ${str(input.description)}` : `$ ${str(input.command)}`,
    Grep: `searching "${str(input.pattern)}"`,
    Glob: `finding ${str(input.pattern)}`,
    WebFetch: `fetching ${str(input.url)}`,
    WebSearch: `web search "${str(input.query)}"`,
    Agent: `starting agent: ${str(input.description)}`,
    Skill: `skill ${str(input.skill)}`,
  }

  return clip(tool === 'WebFetch' ? (byTool[tool] ?? tool) : shortPaths(byTool[tool] ?? tool), 70)
}

/** Long absolute paths cut to their last two parts: `…/layout/Footer.tsx`. */
export const shortPaths = (text: string): string =>
  text.replace(/(?:\/[\w.@-]+){3,}\/?/g, path => `…/${path.split('/').filter(Boolean).slice(-2).join('/')}`)

/** The file a call reads or writes, if any. */
export const touchOf = (tool: string, input: Record<string, unknown>): Touch | undefined => {
  const path = clean(str(input.file_path) || str(input.notebook_path))

  return PATH_TOOLS.includes(tool) && path
    ? { path, isWrite: WRITE_TOOLS.includes(tool) }
    : undefined
}

export const openStep = (steps: Step[] | undefined): Step | undefined =>
  [...(steps ?? [])].reverse().find(s => s.endedAt === undefined)

/** The same call, again and again: the last few finished steps are identical. */
export const isLooping = (steps: Step[] | undefined): boolean => {
  const done = (steps ?? []).filter(s => s.endedAt !== undefined).slice(-LOOP_REPEATS)

  return done.length === LOOP_REPEATS && done.every(s => s.tool === done[0]?.tool && s.detail === done[0]?.detail)
}

/** needs-you: a permission ask or a question waits on the person;
 *  looping: the same call repeated; stuck: no token growth for 60 s while
 *  running, or one tool over 5 min; zombie: listed live, nothing for 10 min. */
export const healthOf = (a: AgentView, steps: Step[] | undefined, now: number, askSince?: number): Health => {
  const open = openStep(steps)
  const samples = a.tokenSamples
  const recent = samples.slice(-12)
  const isFlat = recent.length >= 12 && recent.every(n => n === recent[0])
  const isToolLong = open !== undefined && now - open.startedAt > STUCK_TOOL_MS
  const byStatus: Record<string, Health> = {
    completed: 'done',
    failed: 'failed',
    killed: 'killed',
  }
  const quietFor = now - a.lastActiveAt
  const isAsking = askSince !== undefined && now - askSince >= ASK_AFTER_MS

  return (
    byStatus[a.status] ??
    (isAsking
      ? 'needs-you'
      : a.status === 'waiting'
        ? 'waiting'
        : isLooping(steps)
          ? 'looping'
          : quietFor > ZOMBIE_MS
            ? 'zombie'
            : a.status === 'running' && (isToolLong || (isFlat && now - a.startTime > STUCK_TOKENS_MS && open === undefined))
              ? 'stuck'
              : 'ok')
  )
}

/** Tokens the agent processed over its whole run, from its own requests. */
export const totalTokensOf = (usage: readonly { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }[] | undefined): number =>
  (usage ?? []).reduce(
    (n, u) => n + u.input_tokens + u.output_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    0,
  )

/** Layout by the pane's width in cells. */
export type Layout = 'compact' | 'regular' | 'wide'
export const layoutOf = (columns: number): Layout => (columns < 44 ? 'compact' : columns < 70 ? 'regular' : 'wide')

/** Budget alerts not yet sent: one per agent over its budget, one per run. */
export const budgetAlerts = (
  agents: AgentView[],
  runId: string,
  agentBudget: number,
  runBudget: number,
  sent: string[],
): { key: string; text: string }[] => {
  const perAgent = agents
    .filter(a => agentBudget > 0 && (a.usd ?? 0) > agentBudget && !sent.includes(`agent-${a.id}`))
    .map(a => ({ key: `agent-${a.id}`, text: `${a.description} passed ${usd(agentBudget)} (now ${usd(a.usd)})` }))
  const total = agents.reduce((n, a) => n + (a.usd ?? 0), 0)
  const top = [...agents].sort((x, y) => (y.usd ?? 0) - (x.usd ?? 0)).slice(0, 2).map(a => a.description).join(', ')
  const perRun =
    runBudget > 0 && total > runBudget && !sent.includes(`run-${runId}`)
      ? [{ key: `run-${runId}`, text: `Subagents passed ${usd(runBudget)} this run (now ${usd(total)}); most: ${top}` }]
      : []

  return [...perAgent, ...perRun]
}

export const healthColor = (state: Health): string =>
  ({ ok: 'success', 'needs-you': 'permission', looping: 'warning', stuck: 'warning', zombie: 'error', waiting: 'suggestion', failed: 'error', killed: 'inactive', done: 'inactive' })[state]

export const dot = (state: Health): string =>
  ({ ok: '●', 'needs-you': '?', looping: '↻', stuck: '▲', zombie: '✖', waiting: '◌', failed: '✖', killed: '■', done: '✓' })[state]

export const HEALTH_WORD: Record<Health, string> = {
  ok: 'working',
  'needs-you': 'needs you',
  looping: 'looping',
  stuck: 'stuck',
  zombie: 'no activity',
  waiting: 'waiting',
  done: 'done',
  failed: 'failed',
  killed: 'stopped',
}

/** Problems first, then working, then finished. */
export const healthRank = (state: Health): number =>
  ({ 'needs-you': 0, looping: 1, stuck: 1, zombie: 1, failed: 2, ok: 3, waiting: 3, done: 4, killed: 4 })[state]

/** Agents in tree order with their depth: children under their parent. */
export const treeOf = (agents: AgentView[]): { agent: AgentView; depth: number }[] => {
  const ids = new Set(agents.map(a => a.id))
  // children by parent, worked out once (a run of hundreds of agents stays quick)
  const byParent = new Map<string | undefined, AgentView[]>()
  for (const a of agents) {
    const parent = a.parentId && ids.has(a.parentId) ? a.parentId : undefined
    byParent.set(parent, [...(byParent.get(parent) ?? []), a])
  }
  const kids = (parent: string | undefined) => byParent.get(parent) ?? []
  const walk = (parent: string | undefined, depth: number): { agent: AgentView; depth: number }[] =>
    kids(parent).flatMap(agent => [{ agent, depth }, ...walk(agent.id, depth + 1)])

  return walk(undefined, 0)
}

/** Files written by more than one live loop (main included). */
export const conflictsOf = (touched: Record<string, Touch[]>, liveIds: string[]): Record<string, string[]> => {
  const writers: Record<string, string[]> = {}
  for (const id of [MAIN, ...liveIds]) {
    for (const t of touched[id] ?? []) {
      if (t.isWrite && !(writers[t.path] ?? []).includes(id)) {
        writers[t.path] = [...(writers[t.path] ?? []), id]
      }
    }
  }

  return Object.fromEntries(Object.entries(writers).filter(([, who]) => who.length > 1))
}

export const elapsed = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)

  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60}m` : `${m}:${String(s % 60).padStart(2, '0')}`
}

export const tokens = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)

export const usd = (n: number | undefined): string => (n === undefined ? '' : `~$${n.toFixed(2)}`)

/** A sparkline of token growth between samples. */
export const sparkline = (samples: number[]): string => {
  const bars = '▁▂▃▄▅▆▇█'
  const deltas = samples.slice(1).map((n, i) => Math.max(0, n - (samples[i] ?? 0)))
  const top = Math.max(1, ...deltas)

  return deltas.map(d => bars[Math.min(7, Math.round((d / top) * 7))]).join('')
}

export const firstLine = (text: string, max = 60): string => clip(text, max)
