import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { AgentView, Ask, BurnSample, Feature, LogLine, Look, Prefs, Replay, RunSummary, Seen, Snapshot, Step, Touch } from '../types'
import type { Health } from './logic'
import {
  HEALTH_WORD,
  MAIN,
  budgetAlerts,
  conflictsOf,
  describeCall,
  dot,
  elapsed,
  firstLine,
  healthColor,
  healthOf,
  healthRank,
  isLive,
  layoutOf,
  openStep,
  tokens,
  totalTokensOf,
  touchOf,
  treeOf,
  usd,
  safeText,
  ASK_AFTER_MS,
} from './logic'
import { DS_ACCENT, DS_RAISED, DS_SAGE, DS_SUCCESS, DS_TEXT, DS_TEXT_MUTED, ORANGE, conductorLines, modelColor } from './pixels'
import { ICON_ALT, badgeSvg, iconSvg, infoSvg } from './icons'
import type { IconName } from './icons'
import { estimateRows, lastOffset, nextOffset } from './frame'
import { type Hot, type Op, applyOps } from './queue'
import { agentTypeOf, ago, barColor, barsOf, burnOf, changeOf, changedFiles, eventsOf, animalOf, animalSvg, animalsFor, animalText, faceSvg, faceText, isRecapEmpty, outcomeOf, mergeTouch, momentOf, perMinute, recapOf, seenStep, skillsOf, summaryOf, timelineSvg, timelineText } from './watching'

// JSX compiles to calls of a global `h`: never name a variable `h` in this file.
const PANE = 'subagent-zoo'
const TITLE = 'Subagent Zoo'
const PREFS_KEY = 'prefs'
const RUNS_KEY = 'runs'
const RUNS_KEPT = 10
/** The agent look; older prefs only knew faces on or off. */
const lookOf = (p: Prefs): Look => p.look ?? (p.isFaces === true ? 'faces' : 'icons')
const withLook = (p: Prefs, look: Look): Prefs => ({ ...p, look, isFaces: look === 'faces' })
/** Simple view, the default: the pane shows only the agents, as animals; every other part, alert and line is off. */
const isSimpleView = (p: Prefs): boolean => p.isSimple !== false

const DEFAULT_PREFS: Prefs = { isAutoOpen: true, isNotify: false, agentBudgetUsd: 1, runBudgetUsd: 5, isFaces: false, isSimple: true, off: [] }
const ASK_TOOLS = ['AskUserQuestion', 'ExitPlanMode']
/** How long a call may wait to start before it counts as waiting on the person. */
const ASK_WAIT_MS = 1500
/** A moment for a new subagent to show in the agent list. */
const SPAWN_SETTLE_MS = 300

const snapA = atom({ plugin: 'subagent-zoo', key: 'snap' } as const, { at: 0, agents: [] } as Snapshot, { shape: 'snap-2' })
const stepsA = atom({ plugin: 'subagent-zoo', key: 'steps' } as const, {} as Record<string, Step[]>, { shape: 'steps-2' })
const countsA = atom({ plugin: 'subagent-zoo', key: 'counts' } as const, {} as Record<string, number>, { shape: 'counts-1' })
const touchedA = atom({ plugin: 'subagent-zoo', key: 'touched' } as const, {} as Record<string, Touch[]>, { shape: 'touched-1' })
const expandedA = atom({ plugin: 'subagent-zoo', key: 'expanded' } as const, {} as Record<string, boolean>, { shape: 'expanded-1' })
const prefsA = atom({ plugin: 'subagent-zoo', key: 'prefs' } as const, DEFAULT_PREFS, { shape: 'prefs-4' })
const asksA = atom({ plugin: 'subagent-zoo', key: 'asks' } as const, {} as Record<string, Ask>, { shape: 'asks-1' })
const alertedA = atom({ plugin: 'subagent-zoo', key: 'alerted' } as const, [] as string[], { shape: 'alerted-1' })
const logsA = atom({ plugin: 'subagent-zoo', key: 'logs' } as const, {} as Record<string, LogLine[]>, { shape: 'logs-1' })
const burnA = atom({ plugin: 'subagent-zoo', key: 'burn' } as const, [] as BurnSample[], { shape: 'burn-1' })
const seenA = atom({ plugin: 'subagent-zoo', key: 'seen' } as const, { wasShown: false } as Seen, { shape: 'seen-1' })
const replayA = atom({ plugin: 'subagent-zoo', key: 'replay' } as const, { isOn: false, index: 0 } as Replay, { shape: 'replay-1' })
const scrollA = atom({ plugin: 'subagent-zoo', key: 'scroll' } as const, {} as Record<string, number>, { shape: 'scroll-1' })
// how far each view's window may go, from its last drawing
const scrollMax: Record<string, number> = {}
const runsA = atom({ plugin: 'subagent-zoo', key: 'runs' } as const, [] as RunSummary[], { shape: 'runs-1' })
const closedA = atom({ plugin: 'subagent-zoo', key: 'isClosedThisRun' } as const, false)

const effortText = (effort: unknown): string | undefined => (effort === undefined ? undefined : String(effort))

const shortModel = (model: string | undefined): string => (model ?? '').replace(/^claude-/, '')
/** The model family alone: `haiku`, `sonnet`, `opus`. */
const family = (model: string | undefined): string => shortModel(model).replace(/-\d.*$/, '')

const OUTCOME_MARK = { ok: '✓', error: '✕', denied: '⊘' } as const
const QUIET_TOOLS = ['SubagentHandback']
const CONSOLE_BG = DS_RAISED
/** The site's `line` token: dividers between sections. */
const LINE = '#555250'
const RAIL = '#5B6470'

// Root agents grouped by what the person must do, most urgent first.
type Group = 'NEEDS YOU' | 'ATTENTION' | 'WORKING' | 'DONE'
const GROUPS: Group[] = ['NEEDS YOU', 'ATTENTION', 'WORKING', 'DONE']
const GROUP_OF_RANK: Record<number, Group> = { 0: 'NEEDS YOU', 1: 'ATTENTION', 2: 'ATTENTION', 3: 'WORKING', 4: 'DONE' }
const GROUP_ABOUT: Record<Group, string> = {
  'NEEDS YOU': 'Agents waiting for you: a permission to allow or a question to answer.',
  ATTENTION: 'Agents with a problem: stuck, looping, quiet for 10 minutes, or failed.',
  WORKING: 'Agents running normally, and agents waiting on their own subagents.',
  DONE: 'Agents that finished or were stopped.',
}
const BUDGET_ABOUT =
  'Cost alerts tell you (a message here, and a desktop alert when alerts are on) when estimated spending passes a limit: once per agent, and once per run. They never stop an agent. Costs are estimates from token prices, not your bill.'
const GROUP_COLOR: Record<Group, string> = { 'NEEDS YOU': DS_ACCENT, ATTENTION: 'warning', WORKING: DS_SAGE, DONE: DS_SUCCESS }

// Tool calls by kind, for the TOOLS line.
const STATIONS = [
  { name: 'Shell', tools: ['Bash'] },
  { name: 'Files', tools: ['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit'] },
  { name: 'Search', tools: ['Grep', 'Glob'] },
  { name: 'Web', tools: ['WebFetch', 'WebSearch'] },
  { name: 'Agents', tools: ['Agent'] },
]

/** A short fixed-width tag for an agent in the steps console. */
function tagOf(name: string, width: number): string {
  const short = name.replace(/^(demo|child|task)\s*:\s*/i, '')

  return (short.length > width ? `${short.slice(0, width - 1)}…` : short).padEnd(width)
}
const AS_COMMAND: Record<string, string> = { Read: 'cat', Grep: 'grep', Glob: 'find', Edit: 'edit', MultiEdit: 'edit', Write: 'write' }

/** A step as a shell-like line for the steps console: `cat a.ts`, `grep "x"`, `$ npm test`. */
function asCommand(tool: string, detail: string): string {
  const verb = AS_COMMAND[tool]

  return verb ? `${verb} ${detail.replace(/^\S+ /, '')}` : detail
}

// Module variables start over on a reload; session.start restarts the poll.
let timer: { cancel: () => void } | undefined
let seenTimer: { cancel: () => void } | undefined
let isPolling = false
let lastStatus: string | undefined

// A state write must never break the call it watches.
async function safe(work: Promise<unknown>): Promise<void> {
  try {
    await work
  } catch {
    // ignored: the view just misses one update
  }
}

/** Says a thing in the app, and on the desktop too when alerts are on. */
function alert($: EngineInterface, text: string, key: string, isNotify: boolean, isSimple = false): void {
  if (isSimple) return
  void $.ui.toast(text)
  if (isNotify) {
    void $.ui.notify(text, { title: TITLE, key })
  }
}

// Tool calls' bookkeeping, written in batches (see queue.ts).
const FLUSH_MS = 250
let pending: Op[] = []
let inFlight: Op[] = []
let isFlushScheduled = false
let isFlushing = false

function queue($: EngineInterface, op: Op): void {
  pending.push(op)
  if (!isFlushScheduled) {
    isFlushScheduled = true
    void safe(
      $.clock.sleep(FLUSH_MS).then(() => {
        isFlushScheduled = false

        return flush($)
      }),
    )
  }
}

/** Writes the waiting notes in one batch. */
async function flush($: EngineInterface): Promise<void> {
  if (isFlushing || pending.length === 0) return
  isFlushing = true
  inFlight = pending
  pending = []
  try {
    const [steps, counts, touched] = await Promise.all([read($, stepsA), read($, countsA), read($, touchedA)])
    const next = applyOps({ steps, counts, touched }, inFlight)
    await Promise.all([
      next.steps !== steps ? update($, stepsA, () => next.steps) : undefined,
      next.counts !== counts ? update($, countsA, () => next.counts) : undefined,
      next.touched !== touched ? update($, touchedA, () => next.touched) : undefined,
    ])
  } finally {
    inFlight = []
    isFlushing = false
  }
  if (pending.length > 0 && !isFlushScheduled) void safe(flush($))
}

/** Steps, counts and files as they are now, the notes not yet written included. */
async function readHot($: EngineInterface): Promise<Hot> {
  const [steps, counts, touched] = await Promise.all([read($, stepsA), read($, countsA), read($, touchedA)])

  return applyOps(applyOps({ steps, counts, touched }, inFlight), pending)
}

async function poll($: EngineInterface): Promise<void> {
  if (isPolling) {
    return
  }
  isPolling = true
  await safe(flush($))
  try {
    const [list, usage, prev, steps, prefs, asks, alerted] = await Promise.all([
      $.agent.list(),
      $.session.usage(),
      read($, snapA),
      readHot($).then(hot => hot.steps),
      read($, prefsA),
      read($, asksA),
      read($, alertedA),
    ])
    const now = await $.clock.now()
    const agents: AgentView[] = list.map(a => {
      const old = prev.agents.find(p => p.id === a.id)
      const last = steps[a.id]?.at(-1)
      const stepAt = last ? (last.endedAt ?? last.startedAt) : 0
      const isChanged = !old || old.tokenCount !== a.tokenCount || old.status !== a.status
      const isAlive = ['pending', 'running', 'waiting', 'idle'].includes(a.status)

      return {
        id: a.id,
        parentId: a.parentId,
        type: a.type,
        // agent names come from the model: drawn only once made safe
        description: safeText(a.description ?? '').slice(0, 300),
        label: safeText(a.label ?? '').slice(0, 120),
        status: a.status,
        startTime: a.startTime,
        model: a.model,
        effort: effortText(a.effort),
        tokenCount: a.tokenCount,
        totalTokens: Math.max(totalTokensOf(a.usage), a.tokenCount),
        tokenSamples: [...a.tokenSamples],
        contextWindowSize: a.contextWindowSize,
        usd: a.cost?.usd,
        lastActiveAt: Math.max(isChanged || !old ? now : old.lastActiveAt, stepAt),
        endedAt: isAlive ? undefined : (old?.endedAt ?? now),
      }
    })
    // The engine may stop listing a finished subagent (a child of a child):
    // keep it, settled, while it belongs to the run on screen.
    const gone = prev.agents
      .filter(p => !agents.some(a => a.id === p.id))
      .filter(p => prev.runStartedAt !== undefined && p.startTime >= prev.runStartedAt - 1000)
      .map(p => (isLive(p) ? { ...p, status: 'completed', endedAt: p.endedAt ?? now } : p))
    agents.push(...gone)
    const anyLive = agents.some(isLive)
    const isNewRun = anyLive && (prev.runStartedAt === undefined || prev.runEndedAt !== undefined)
    const isRunOver = !anyLive && prev.runStartedAt !== undefined && prev.runEndedAt === undefined
    const next: Snapshot = {
      at: now,
      agents,
      sessionUsd: usage.cost?.usd,
      runStartedAt: isNewRun ? Math.min(now, ...agents.filter(isLive).map(a => a.startTime)) : prev.runStartedAt,
      runEndedAt: isNewRun ? undefined : isRunOver ? now : prev.runEndedAt,
    }
    await update($, snapA, () => next)
    if (isNewRun) {
      await update($, closedA, () => false)
    }

    const runAgents = agents.filter(a => next.runStartedAt === undefined || a.startTime >= next.runStartedAt - 1000)

    // The run's totals each poll while it runs, for the burn rate.
    if (anyLive) {
      const sample: BurnSample = {
        at: now,
        tokens: runAgents.reduce((n, a) => n + a.totalTokens, 0),
        usd: runAgents.reduce((n, a) => n + (a.usd ?? 0), 0),
      }
      await safe(update($, burnA, all => [...(isNewRun ? [] : all).filter(b => b.at < now), sample].slice(-90)))
    }
    const healthNow = (a: AgentView): Health => healthOf(a, steps[a.id], now, asks[a.id]?.since)

    // Changes worth saying: needs-you always in the app, the rest when alerts are on.
    for (const a of agents) {
      const old = prev.agents.find(p => p.id === a.id)
      const before = old ? healthOf(old, steps[a.id], prev.at, asks[a.id]?.since) : 'ok'
      const after = healthNow(a)
      if (after !== before && after === 'needs-you') {
        alert($, `${firstLine(a.description, 50)} needs you`, `${a.id}-ask`, prefs.isNotify, isSimpleView(prefs))
      } else if (after !== before && prefs.isNotify && !isSimpleView(prefs) && ['done', 'failed', 'stuck', 'looping', 'zombie'].includes(after)) {
        void $.ui.notify(`${firstLine(a.description, 50)}: ${HEALTH_WORD[after]}`, { title: TITLE, key: `${a.id}-${after}` })
      }
    }
    // A finished run goes to Past runs, kept across sessions.
    if (isRunOver && next.runStartedAt !== undefined && runAgents.length > 0) {
      const summary = summaryOf(runAgents, healthNow, next.runStartedAt, now)
      const runs = [summary, ...(await read($, runsA))].slice(0, RUNS_KEPT)
      await safe(update($, runsA, () => runs))
      await safe($.store.set(RUNS_KEY, runs))
    }
    if (isRunOver && prefs.isNotify && !isSimpleView(prefs)) {
      void $.ui.notify(`All ${runAgents.length} subagents finished`, { title: TITLE, key: 'run-over' })
    }

    // Budget alerts, once each.
    const due = budgetAlerts(runAgents, String(next.runStartedAt ?? 0), prefs.agentBudgetUsd, prefs.runBudgetUsd, alerted)
    for (const one of due) {
      alert($, one.text, one.key, prefs.isNotify, isSimpleView(prefs))
    }
    if (due.length > 0) {
      await update($, alertedA, sent => [...sent, ...due.map(d => d.key)].slice(-200))
    }

    // Status line: Agents 2/4 · 1 needs you · ~$0.40
    const running = runAgents.filter(isLive).length
    const needing = agents.filter(a => healthNow(a) === 'needs-you').length
    const trouble = agents.filter(a => ['stuck', 'looping', 'zombie'].includes(healthNow(a))).length
    const runCost = runAgents.reduce((n, a) => n + (a.usd ?? 0), 0)
    let status =
      running > 0
        ? [
            `Agents ${running}/${runAgents.length}`,
            needing > 0 ? `${needing} needs you` : '',
            trouble > 0 ? `${trouble} stuck` : '',
            runCost > 0 ? usd(runCost) : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : undefined
    if (!isOn(prefs, 'status')) {
      status = undefined
    }
    if (status !== lastStatus) {
      lastStatus = status
      void $.ui.status(status)
    }

    // Every agent's own conversation: rows show its latest tool call from it,
    // as tool hooks may not see a nested agent's calls. Read once more after it ends.
    const known = await read($, logsA)
    await refreshLogs($, agents.filter(a => isLive(a) || known[a.id] === undefined).map(a => a.id))

    if (!anyLive && timer) {
      timer.cancel()
      timer = undefined
    }
  } finally {
    isPolling = false
  }
}

/** Is the pane in sight? Starts a recap when it comes back after a while away. */
async function checkSeen($: EngineInterface): Promise<void> {
  const [panes, now, prev] = await Promise.all([$.ui.panes(), $.clock.now(), read($, seenA)])
  const next = seenStep(prev, panes.some(p => p.id === PANE && p.isShown), now)
  if (next !== prev) {
    await update($, seenA, () => next)
  }
}

function ensurePolling($: EngineInterface): void {
  if (!timer) {
    timer = $.clock.every(1000, () => {
      void safe(poll($))
    })
  }
}

async function openPane($: EngineInterface): Promise<boolean> {
  const opened = await $.ui.open({ id: PANE, title: TITLE })

  return opened.isPlaced
}

async function markAsk($: EngineInterface, loop: string, tool: string, at?: number): Promise<void> {
  const since = at ?? (await $.clock.now())
  await safe(update($, asksA, all => ({ ...all, [loop]: { tool, since } })))
}

/** Calls made but not yet running, by id: one still here after a moment is waiting on the person. */
const notRunYet = new Set<string>()

async function watchForAsk($: EngineInterface, loop: string, tool: string, id: string, since: number): Promise<void> {
  await $.clock.sleep(ASK_WAIT_MS)
  if (!notRunYet.has(id)) return
  await markAsk($, loop, tool, since)
  // still waiting once it counts as "needs you": tell the status line and alerts now, not at the next poll
  await $.clock.sleep(Math.max(0, ASK_AFTER_MS - ASK_WAIT_MS))
  if (notRunYet.has(id)) await poll($)
}

async function clearAsk($: EngineInterface, loop: string): Promise<void> {
  // nearly every call ends with nothing to clear: no write, so no redraw
  if (!(loop in (await read($, asksA)))) return
  await safe(
    update($, asksA, all => {
      const { [loop]: _gone, ...rest } = all

      return rest
    }),
  )
}

/** An agent's own conversation, newest last, boiled down to lines: its task,
 *  what it says, and each tool call with its outcome. */
async function readLogs($: EngineInterface, agentId: string): Promise<LogLine[]> {
  const found = await $.session.messages({ agentId, last: 16 })
  if ('deny' in found) {
    return [{ kind: 'say', text: `(cannot read this agent: ${String(found.deny)})` }]
  }
  const lines = found.flatMap((m, i): LogLine[] =>
    m.role === 'user'
      ? i === 0 && m.text
        ? [{ kind: 'task', text: firstLine(m.text, 160) }]
        : []
      : [
          ...(m.text ? [{ kind: 'say' as const, text: firstLine(m.text.trim(), 200) }] : []),
          ...m.toolUses
            .filter(use => !QUIET_TOOLS.includes(use.tool))
            .map(use => ({
              kind: 'tool' as const,
              text: asCommand(use.tool, describeCall(use.tool, use.input)),
              isError: use.isError === true,
              isOpen: use.text === undefined,
              ...(use.isError === true && use.text ? { error: firstLine(use.text.trim(), 300) } : {}),
            })),
        ],
  )

  return lines.slice(-12)
}

/** Refreshes the inside view of every opened agent. */
async function refreshLogs($: EngineInterface, ids: string[]): Promise<void> {
  if (ids.length === 0) {
    return
  }
  const fresh = await Promise.all(ids.map(async id => [id, await readLogs($, id)] as const))
  await safe(update($, logsA, all => ({ ...all, ...Object.fromEntries(fresh) })))
}

/** `›`: opens or closes the inside view of an agent in the pane. */
async function toggleInside($: EngineInterface, agentId: string): Promise<void> {
  const expanded = await read($, expandedA)
  const isOpen = expanded[agentId] !== true
  await update($, expandedA, all => ({ ...all, [agentId]: isOpen }))
  if (isOpen) {
    await refreshLogs($, [agentId])
  }
}

/** Puts a transcript in the main view; where the app refuses, says why. */
async function showTranscript($: EngineInterface, agentId: string | undefined): Promise<void> {
  const shown = await $.ui.view(agentId === undefined ? {} : { agentId })
  if (shown.deny !== undefined) {
    void $.ui.toast(`Transcript view not available here: ${shown.deny}`)
  }
}

// What Settings lists: each part of the mod a person can turn off.
const FEATURES: { id: Feature; name: string; about: string }[] = [
  { id: 'band', name: 'Band above the prompt', about: 'One line above the chat box while agents run: how many, who needs you, time and cost.' },
  { id: 'status', name: 'Status line', about: 'A short summary in the status bar, like "Agents 2/4 · 1 needs you · ~$0.40".' },
  { id: 'timeline', name: 'Run timeline', about: 'One bar per agent on one clock, with a tick for each tool call.' },
  { id: 'files', name: 'Changed files', about: 'Files the agents wrote, with lines added and removed and who wrote them.' },
  { id: 'burn', name: 'Burn rate', about: 'Tokens per minute and estimated cost per hour while agents run.' },
  { id: 'away', name: 'While you were away', about: 'A short recap when you come back to the pane after 30 seconds or more.' },
  { id: 'replay', name: 'Replay', about: 'Step through a run one tool call at a time.' },
  { id: 'past', name: 'Past runs', about: 'The last 10 finished runs, kept across sessions.' },
  { id: 'skills', name: 'Skills used', about: 'The skills each agent loaded, on its row.' },
  { id: 'tools', name: 'Tools line', about: 'Calls, time spent and failures for each kind of tool.' },
  { id: 'steps', name: 'Steps & files console', about: 'Every tool call of every agent in one list, newest last.' },
  { id: 'hints', name: 'Hover hints', about: 'Small ⓘ marks that explain an item when you point at them (desktop).' },
]
const BUDGET_STEP = 0.5
// rows drawn at most, so a run of hundreds of agents stays quick to draw
const WORKING_ROWS = 25
const DONE_ROWS = 10
const SIMPLE_ROWS = 60
/** Settings rows sit this many cells in from their category title. */
const INDENT = 2

/** Changes the preferences now and keeps them for the next sessions. */
async function savePrefs($: EngineInterface, change: (p: Prefs) => Prefs): Promise<void> {
  const next = change({ ...DEFAULT_PREFS, ...(await read($, prefsA)) })
  await update($, prefsA, () => next)
  await safe($.store.set(PREFS_KEY, next))
}

/** Whether a part of the mod is on. */
const isOn = (prefs: Prefs, feature: Feature): boolean => !isSimpleView(prefs) && !(prefs.off ?? []).includes(feature)

/** A call's end: its outcome and time, and the lines a write changed. */
async function afterCall(
  $: EngineInterface,
  loop: string,
  tool: string,
  input: Record<string, unknown>,
  step: Step | undefined,
  touch: ReturnType<typeof touchOf>,
  ran: unknown,
): Promise<void> {
  const endedAt = await $.clock.now()
  // The outcome, and why it failed in the words the model read (kept short).
  const { outcome, error } = outcomeOf(ran)
  if (step) {
    queue($, { kind: 'end', loop, id: step.id, patch: { endedAt, outcome, ...(error ? { error } : {}) } })
  }
  await clearAsk($, loop)
  if (touch?.isWrite && outcome === 'ok') {
    queue($, { kind: 'touch', loop, touch, change: changeOf(tool, input) })
  }
}

/** `/subagent-zoo` and `/subagents`: change a setting, or open the pane. The reply is for the person alone. */
async function runCommand($: EngineInterface, args: string): Promise<{ text: string; isTextDisplayOnly: true }> {
  const [what, which, amount] = args.trim().toLowerCase().split(/\s+/)
  const prefs = await read($, prefsA)
  const money = Number(amount)
  const isMoney = Number.isFinite(money) && money >= 0
  const changed: Prefs | undefined =
    what === 'auto' && (which === 'on' || which === 'off')
      ? { ...prefs, isAutoOpen: which === 'on' }
      : what === 'notify' && (which === 'on' || which === 'off')
        ? { ...prefs, isNotify: which === 'on' }
        : what === 'faces' && (which === 'on' || which === 'off')
          ? withLook(prefs, which === 'on' ? 'faces' : 'icons')
        : what === 'simple' && (which === 'on' || which === 'off')
          ? { ...prefs, isSimple: which === 'on' }
        : what === 'look' && (which === 'icons' || which === 'faces' || which === 'animals')
          ? withLook(prefs, which)
        : what === 'budget' && which === 'agent' && isMoney
          ? { ...prefs, agentBudgetUsd: money }
          : what === 'budget' && which === 'run' && isMoney
            ? { ...prefs, runBudgetUsd: money }
            : undefined
  if (changed) {
    await update($, prefsA, () => changed)
    await $.store.set(PREFS_KEY, changed)
  } else {
    await update($, closedA, () => false)
    await openPane($)
    await safe(poll($))
  }
  const budget = (n: number): string => (n > 0 ? usd(n) : 'off')

  return {
    text: changed
      ? `Subagent Zoo: auto-open ${changed.isAutoOpen ? 'on' : 'off'}, desktop alerts ${changed.isNotify ? 'on' : 'off'}, simple view ${isSimpleView(changed) ? 'on' : 'off'}, look ${lookOf(changed)}, budget per agent ${budget(changed.agentBudgetUsd)}, per run ${budget(changed.runBudgetUsd)} (estimates).`
      : 'Subagents pane opened.',
    // For the person alone: the reply never goes into a model request.
    isTextDisplayOnly: true,
  }
}

async function openAfterSpawn($: EngineInterface): Promise<void> {
  await $.clock.sleep(SPAWN_SETTLE_MS)
  ensurePolling($)
  await poll($)
  const [snap, prefs, isClosed] = await Promise.all([read($, snapA), read($, prefsA), read($, closedA)])
  if (snap.agents.some(isLive) && prefs.isAutoOpen && !isClosed) {
    await openPane($)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // the zoo's own name, and the plain word people try first
    for (const name of ['subagent-zoo', 'subagents']) {
      await $.command.register({
        name,
        description:
          'Subagent Zoo: open the pane; "simple on|off", "auto on|off", "notify on|off", "look icons|faces|animals", "budget agent <usd>", "budget run <usd>" (0 turns a budget off)',
        argumentHint: '[simple on|off | auto on|off | notify on|off | look icons|faces|animals | budget agent|run <usd>]',
      })
    }
    const stored = (await $.store.get(PREFS_KEY)) as Partial<Prefs> | undefined
    await safe(update($, prefsA, () => ({ ...DEFAULT_PREFS, ...stored })))
    const storedRuns = await $.store.get(RUNS_KEY)
    if (Array.isArray(storedRuns)) {
      // older versions kept the costliest agent's task text; keep its type only
      const runs = (storedRuns as RunSummary[]).slice(0, RUNS_KEPT).map(r => ({ ...r, top: agentTypeOf(r.top) }))
      await safe(update($, runsA, () => runs))
      if (JSON.stringify(runs) !== JSON.stringify(storedRuns)) await safe($.store.set(RUNS_KEY, runs))
    }
    await safe(poll($))
    const snap = await read($, snapA)
    if (snap.agents.some(isLive)) {
      ensurePolling($)
    }
    seenTimer?.cancel()
    seenTimer = $.clock.every(2000, () => {
      void safe(checkSeen($))
    })

    return next(e)
  })

  // our own two commands, answered with a reply for the person alone
  on('command.run', { command: 'subagent-zoo' }, async ($, e) => runCommand($, e.args))
  on('command.run', { command: 'subagents' }, async ($, e) => runCommand($, e.args))

  // A subagent starts: the spawn goes on untouched; the pane opens a moment later.
  on('agent.spawn', async ($, e, next) => {
    void safe(openAfterSpawn($))

    return next(e)
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE && e.origin.kind === 'person') {
      await safe(update($, closedA, () => true))
    }

    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    // Plumbing calls (a subagent handing its report back) are not steps.
    if (QUIET_TOOLS.includes(e.tool)) {
      return next(e)
    }
    // Watch only: the call runs once, untouched, and its result is returned as
    // it came. Nothing here may fail it, so the bookkeeping around it is guarded.
    const loop = e.agentId ?? MAIN
    const input = e as unknown as Record<string, unknown>
    let step: Step | undefined
    let touch: ReturnType<typeof touchOf>
    try {
      const startedAt = await $.clock.now()
      step = { id: e.tool_use_id ?? `${loop}-${startedAt}-${e.tool}`, tool: e.tool, detail: describeCall(e.tool, input), startedAt }
      const added = step
      touch = touchOf(e.tool, input)
      const seen = touch
      queue($, { kind: 'add', loop, step: added })
      if (seen) {
        // a write counts once it has happened (after the call), so a failed or refused one never shows as a change
        queue($, { kind: 'touch', loop, touch: { ...seen, isWrite: false } })
      }
      if (ASK_TOOLS.includes(e.tool)) {
        await markAsk($, loop, e.tool)
      } else {
        // not running yet after a moment: the call waits on the person's OK
        notRunYet.add(added.id)
        void safe(watchForAsk($, loop, e.tool, added.id, startedAt))
      }
      if (e.agentId) {
        ensurePolling($)
      }
    } catch {
      // the view misses this step; the call goes on
    }
    const ran = await next(e)
    if (step) notRunYet.delete(step.id)
    await safe(afterCall($, loop, e.tool, input, step, touch, ran))

    return ran
  })

  // Allowed and about to run: any permission ask on this call is settled
  // (a long Agent call must not read as "needs you" while its children work).
  on('tool.run', async ($, e, next) => {
    notRunYet.delete(e.tool_use_id)
    if (!ASK_TOOLS.includes(e.tool)) {
      await safe(clearAsk($, e.agentId ?? MAIN))
    }

    return next(e)
  })

  // The band above the prompt: one summary line while agents run.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const [snap, steps, asks, prefs] = await Promise.all([read($, snapA), readHot($).then(hot => hot.steps), read($, asksA), read($, prefsA)])
    const live = snap.agents.filter(isLive)
    const isQuiet = e.props.hasSurvey || live.length === 0 || !isOn(prefs, 'band')

    if (isQuiet) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const health = (a: AgentView): Health => healthOf(a, steps[a.id], snap.at, asks[a.id]?.since)
    const needing = live.filter(a => health(a) === 'needs-you')
    const trouble = live.filter(a => ['stuck', 'looping', 'zombie'].includes(health(a))).length
    const runAgents = snap.agents.filter(a => snap.runStartedAt === undefined || a.startTime >= snap.runStartedAt - 1000)
    const runCost = runAgents.reduce((n, a) => n + (a.usd ?? 0), 0)
    const isOver = prefs.runBudgetUsd > 0 && runCost > prefs.runBudgetUsd
    const isNarrow = e.props.bodyColumns < 60

    return (
      <Box flexDirection="row" gap={1} alignItems="center" flexWrap="wrap">
        <Text color={ORANGE}>✻</Text>
        <Text bold>
          {live.length} subagent{live.length > 1 ? 's' : ''}
        </Text>
        {needing.length > 0 && (
          <Text color="permission" bold>
            ? {needing.length === 1 ? `${firstLine(needing[0]?.description ?? '', 24)} needs you` : `${needing.length} need you`}
          </Text>
        )}
        {trouble > 0 && <Text color="warning">▲ {trouble} stuck</Text>}
        {!isNarrow && snap.runStartedAt !== undefined && <Text dimColor>{elapsed(snap.at - snap.runStartedAt)}</Text>}
        {!isNarrow && runCost > 0 && <Text color={isOver ? 'error' : undefined} dimColor={!isOver}>{usd(runCost)}</Text>}
        <Button key="band-open" label="Open ›" onPress={() => openPane($)} />
      </Box>
    )
  })

  // The side pane, in the native agents-pane style: the orchestrator on top,
  // agents grouped by what you must do, children as a tree under their parent.
  // The pane's wheel and scroll keys move its own window, under the fixed header.
  on('ui.scroll', { component: 'Pane', requestId: 'subagent-zoo' }, async ($, e) => {
    const view = (await read($, expandedA)).settings === true ? 'settings' : 'main'
    const max = scrollMax[view] ?? 0
    // a page key moves a window's height; Home and End go to the ends
    await update($, scrollA, all => ({ ...all, [view]: nextOffset(all[view] ?? 0, e.by, max) }))

    return {}
  })

  on('ui.render', { component: 'Pane', requestId: 'subagent-zoo' }, async ($, e) => {
    const els = $.ui.resolve(e)
    const { Box, Button, Text } = els
    // Our own icons where the surface draws Svg (as an image); text marks on the terminal.
    // The terminal's table lists Svg but draws nothing of it: text marks there.
    const Svg = e.surface !== 'terminal' && 'Svg' in els ? els.Svg : undefined
    const icon = (name: IconName, fallback: string, color?: string, title?: string) =>
      Svg ? (
        <Svg source={iconSvg(name, title)} alt={title ?? ICON_ALT[name]} width={18} height={18} isInteractive={title !== undefined || undefined} />
      ) : (
        <Text color={color} bold>
          {fallback}
        </Text>
      )
    const [snap, { steps, counts, touched }, prefs, expanded, asks, logs, burnSamples, seen, replay, pastRuns] = await Promise.all([
      read($, snapA),
      readHot($),
      read($, prefsA),
      read($, expandedA),
      read($, asksA),
      read($, logsA),
      read($, burnA),
      read($, seenA),
      read($, replayA),
      read($, runsA),
    ])
    const shows = (feature: Feature): boolean => isOn(prefs, feature)
    // A small ⓘ that explains the item beside it on hover (desktop; off in Settings).
    const hint = (key: string, title: string) =>
      Svg && shows('hints') ? <Svg key={`hint-${key}`} source={infoSvg(title)} alt={`about: ${title}`} width={14} height={14} isInteractive /> : undefined
    // A thin rule between sections, cut at the pane's edge.
    const divider = (key: string) => (
      <Text key={`div-${key}`} color={LINE} wrap="clip">
        {'─'.repeat(Math.max(20, e.props.bodyColumns * 2))}
      </Text>
    )
    // The view's header stays put; only the part under it scrolls, in a window
    // this hook draws itself (the wheel goes to the ui.scroll hook below).
    const offsets = await read($, scrollA)
    const frame = (view: string, head: JSX.Element, body: JSX.Element) => {
      const bodyRows = e.props.scroll?.bodyRows
      if (!bodyRows) {
        return (
          <Box flexDirection="column" gap={1}>
            {head}
            {body}
          </Box>
        )
      }
      const buttonRows = e.surface === 'terminal' ? 1 : 2
      const windowRows = Math.max(3, bodyRows - estimateRows(head, e.props.bodyColumns, buttonRows) - 2)
      const max = lastOffset(estimateRows(body, e.props.bodyColumns, buttonRows), windowRows)
      scrollMax[view] = max
      const offset = Math.min(offsets[view] ?? 0, max)

      return (
        <Box flexDirection="column" height={bodyRows}>
          <Box key={`${view}-top`} flexDirection="column" flexShrink={0}>
            {head}
            {divider(`${view}-top`)}
          </Box>
          <Box key={`${view}-window`} flexDirection="column" flexGrow={1} flexShrink={1} overflow="hidden">
            <Box key={`${view}-scrolled`} flexDirection="column" flexShrink={0} marginTop={-offset}>
              {body}
            </Box>
          </Box>
        </Box>
      )
    }
    const now = snap.at
    const tick = Math.floor(now / 1000)
    const columns = e.props.bodyColumns
    const layout = layoutOf(columns)
    const isTerminal = e.surface === 'terminal'
    const live = snap.agents.filter(isLive)
    const mainOpen = openStep(steps[MAIN])
    const healthMap = new Map(snap.agents.map(a => [a.id, healthOf(a, steps[a.id], now, asks[a.id]?.since)]))
    const health = (a: AgentView): Health => healthMap.get(a.id) ?? 'ok'
    const needing = live.filter(a => health(a) === 'needs-you').length
    const trouble = live.filter(a => ['stuck', 'looping', 'zombie'].includes(health(a))).length
    const isMainAsking = asks[MAIN] !== undefined && now - asks[MAIN].since >= 2500
    const liveKids = (id: string): number => snap.agents.filter(c => c.parentId === id && isLive(c)).length
    const conflicts = conflictsOf(touched, live.map(a => a.id))
    const nameOf = (id: string): string => (id === MAIN ? 'orchestrator' : (snap.agents.find(a => a.id === id)?.description ?? id))
    const runAgents = snap.agents.filter(a => snap.runStartedAt === undefined || a.startTime >= snap.runStartedAt - 1000)
    const runTime = snap.runStartedAt !== undefined ? elapsed((snap.runEndedAt ?? now) - snap.runStartedAt) : ''
    const runCost = runAgents.reduce((n, a) => n + (a.usd ?? 0), 0)
    const runTokens = runAgents.reduce((n, a) => n + a.totalTokens, 0)
    const isRunOverBudget = prefs.runBudgetUsd > 0 && runCost > prefs.runBudgetUsd
    const settled = runAgents.filter(a => !isLive(a)).length
    const topLive = live.filter(a => !a.parentId || !snap.agents.some(p => p.id === a.parentId)).length
    const quip = isMainAsking
      ? 'waiting for your answer'
      : topLive > 0
        ? `delegating to ${topLive} agent${topLive > 1 ? 's' : ''}`
        : mainOpen
          ? mainOpen.detail
          : runAgents.length > 0
            ? 'all agents settled'
            : 'idle'

    if (e.props.placement === 'widget') {
      return (
        <Box flexDirection="column">
          <Text bold color={ORANGE}>
            ✻ {live.length} running
          </Text>
          {needing > 0 && <Text color="permission">? {needing} needs you</Text>}
          {trouble > 0 && <Text color="warning">▲ {trouble} stuck</Text>}
          <Text dimColor>{firstLine(quip, 30)}</Text>
        </Box>
      )
    }

    // The tree, roots grouped by their most urgent member: a child that needs
    // you lifts its parent's whole group.
    const tree = treeOf(snap.agents).map((item, index) => ({ ...item, index }))
    type Item = (typeof tree)[number]
    // each parent's children and each subtree's rank, worked out once: a run of
    // hundreds of agents sorts in a blink instead of rescanning every agent
    const kidsMap = new Map<string | undefined, Item[]>()
    for (const t of tree) {
      const parent = t.depth === 0 ? undefined : t.agent.parentId
      kidsMap.set(parent, [...(kidsMap.get(parent) ?? []), t])
    }
    const kidsOf = (parentId: string | undefined): Item[] => kidsMap.get(parentId) ?? []
    const ranks = new Map<string, number>()
    const rankOf = (item: Item): number => {
      const known = ranks.get(item.agent.id)
      if (known !== undefined) return known
      const rank = Math.min(healthRank(health(item.agent)), ...kidsOf(item.agent.id).map(rankOf))
      ranks.set(item.agent.id, rank)

      return rank
    }
    const groupOf = (item: Item): Group => GROUP_OF_RANK[rankOf(item)] ?? 'WORKING'
    const sorted = (items: Item[]): Item[] => [...items].sort((x, y) => rankOf(x) - rankOf(y) || x.index - y.index)
    const roots = sorted(kidsOf(undefined))

    const isEndedMood = (mood: Health): boolean => ['done', 'failed', 'killed'].includes(mood)
    const actionOf = (a: AgentView): string => {
      const mood = health(a)
      const open = openStep(steps[a.id])
      const prev = [...(steps[a.id] ?? [])].reverse().find(s => s.endedAt !== undefined)
      const waitingOn = liveKids(a.id)
      const lastTool = [...(logs[a.id] ?? [])].reverse().find(line => line.kind === 'tool')

      return mood === 'needs-you'
        ? `waiting for your OK on ${asks[a.id]?.tool ?? 'a tool'}`
        : mood === 'looping'
          ? `repeating: ${prev?.detail ?? ''}`
          : isEndedMood(mood)
            ? prev
              ? `last: ${prev.detail}`
              : 'returned'
            : waitingOn > 0 && (mood === 'waiting' || open?.tool === 'Agent')
              ? `waiting on ${waitingOn} agent${waitingOn > 1 ? 's' : ''}`
              : open
                ? open.detail
                : lastTool?.isOpen
                  ? lastTool.text
                  : lastTool
                    ? `thinking · after ${lastTool.text}`
                    : a.label && a.label !== a.description
                      ? a.label
                      : 'thinking'
    }
    const markOf = (mood: Health): string => (mood === 'done' ? '✓' : dot(mood))
    const markColor = (a: AgentView): string => {
      const mood = health(a)

      return mood === 'ok' ? modelColor(a.model) : healthColor(mood)
    }
    // 5. Faces, an optional look: the agent's state on a small face.
    const FACE_COLOR: Partial<Record<Health, string>> = {
      'needs-you': DS_ACCENT,
      done: DS_SUCCESS,
      failed: '#F87171',
      killed: DS_TEXT_MUTED,
      zombie: DS_TEXT_MUTED,
      stuck: '#E0B062',
      looping: '#E0B062',
    }
    const look: Look = isSimpleView(prefs) ? 'animals' : lookOf(prefs)
    // a fresh random draw each run: dealt in start order, no repeats until all are out
    const dealt = look === 'animals' ? animalsFor([...runAgents].sort((x, y) => x.startTime - y.startTime).map(a => a.id), snap.runStartedAt ?? 0) : {}
    const agentMark = (a: AgentView, mood: Health) => {
      if (look === 'icons') return icon(mood, markOf(mood), markColor(a), reasonOf(a))
      if (look === 'animals') {
        const animal = dealt[a.id] ?? animalOf(a.id)

        return Svg ? (
          <Svg source={animalSvg(animal, mood, FACE_COLOR[mood] ?? modelColor(a.model), `${animal}: ${reasonOf(a)}`)} alt={`${ICON_ALT[mood]} ${animal}`} width={20} height={20} isInteractive />
        ) : (
          <Text color={markColor(a)}>{animalText(animal, mood, tick)}</Text>
        )
      }

      return Svg ? (
        <Svg source={faceSvg(mood, reasonOf(a))} alt={`${ICON_ALT[mood]} face`} width={20} height={20} isInteractive />
      ) : (
        <Text color={markColor(a)}>{faceText(mood, tick)}</Text>
      )
    }

    const tools = (a: AgentView): string => {
      const n = counts[a.id] ?? 0

      return `${n} tool${n === 1 ? '' : 's'}`
    }
    const took = (a: AgentView): string => elapsed((a.endedAt ?? now) - a.startTime)
    // What the state mark means for this agent, and why: its hover text.
    const reasonOf = (a: AgentView): string => {
      const mood = health(a)
      const lastError = [...(steps[a.id] ?? [])].reverse().find(st => st.outcome === 'error' || st.outcome === 'denied')
      const lastLogError = [...(logs[a.id] ?? [])].reverse().find(l => l.kind === 'tool' && l.isError)
      const why: Record<Health, string> = {
        ok: `Working: ${actionOf(a)}`,
        waiting: `Waiting: ${actionOf(a)}`,
        'needs-you': `Needs you: waiting for your OK on ${asks[a.id]?.tool ?? 'a tool'}`,
        looping: `Looping: the same call 4 times in a row (${actionOf(a).replace(/^repeating: /, '')})`,
        stuck: 'Stuck: no new tokens for over 60 seconds, or one tool running over 5 minutes',
        zombie: 'No activity: listed as running, but nothing happened for 10 minutes',
        failed: `Failed: the agent ended with an error${
          lastError
            ? `. Last failed call: ${lastError.detail}${lastError.error ? ` → ${lastError.error}` : ''}`
            : lastLogError
              ? `. Last failed call: ${lastLogError.text}${lastLogError.error ? ` → ${lastLogError.error}` : ''}`
              : ''
        }`,
        killed: 'Stopped: the agent was stopped before it finished',
        done: `Done in ${took(a)} with ${tools(a)}`,
      }

      return why[mood]
    }

    // A root agent: three lines, the native agents-pane row.
    const rootRow = ({ agent: a }: Item) => {
      const mood = health(a)
      const isEnded = isEndedMood(mood)
      const pct = a.contextWindowSize ? Math.round((a.tokenCount / a.contextWindowSize) * 100) : undefined
      const isOverBudget = prefs.agentBudgetUsd > 0 && (a.usd ?? 0) > prefs.agentBudgetUsd
      const meta = (
        layout === 'compact'
          ? [family(a.model), `${tokens(a.totalTokens)} tok`, took(a)]
          : [
              shortModel(a.model),
              `${tokens(a.totalTokens)} tok`,
              layout === 'wide' && pct !== undefined ? `${pct}% ctx` : '',
              usd(a.usd),
              layout === 'wide' ? `${tokens(perMinute(a, now))}/min` : '',
              tools(a),
              took(a),
            ]
      ).filter(Boolean)

      return (
        <Box key={`ag-${a.id}`} flexDirection="column">
          <Box flexDirection="row" gap={1} alignItems="center">
            {agentMark(a, mood)}
            <Box flexGrow={1} flexShrink={1}>
              <Text bold dimColor={isEnded} wrap="truncate-end">
                {firstLine(a.description, 80)}
              </Text>
            </Box>
            <Button key={`view-${a.id}`} label={expanded[a.id] === true ? 'Close agent' : 'Open agent'} dimColor onPress={() => toggleInside($, a.id)}>
              <Text size="title" weight="bold">{expanded[a.id] === true ? '▾' : '▸'}</Text>
            </Button>
          </Box>
          <Box paddingLeft={2}>
            <Text color={['ok', 'waiting'].includes(mood) || isEnded ? undefined : healthColor(mood)} dimColor={['ok', 'waiting'].includes(mood) || isEnded} wrap="truncate-end">
              ▸ {firstLine(actionOf(a), 100)}
            </Text>
          </Box>
          <Box paddingLeft={2}>
            <Text color={isOverBudget ? 'error' : undefined} dimColor={!isOverBudget} wrap="truncate-end">
              {meta.join(' · ')}
              {isOverBudget ? ' · over budget' : ''}
            </Text>
          </Box>
          {shows('skills') && skillsOf(steps[a.id], logs[a.id]).length > 0 && (
            <Box paddingLeft={2}>
              <Text dimColor wrap="truncate-end">
                skills: <Text color={DS_ACCENT}>{skillsOf(steps[a.id], logs[a.id]).join(', ')}</Text>
              </Text>
            </Box>
          )}
        </Box>
      )
    }

    // Inside an agent, opened from its `›`: its task, what it says, and each
    // tool call, read from its own conversation; live while it runs.
    const inlineSteps = (a: AgentView) =>
      expanded[a.id] === true ? (
        <Box key={`inside-${a.id}`} flexDirection="column" backgroundColor={CONSOLE_BG} paddingX={1} paddingY={1} marginLeft={2}>
          <Box flexDirection="row" gap={1} marginBottom={1} alignItems="center">
            <Box flexGrow={1} flexShrink={1}>
              <Text mono dimColor wrap="truncate-end">
                inside · {isLive(a) ? 'live' : 'finished'}
              </Text>
            </Box>
            <Button key={`full-${a.id}`} label="Full transcript" dimColor onPress={() => showTranscript($, a.id)} />
            <Button key={`hide-${a.id}`} label="Hide" dimColor onPress={() => toggleInside($, a.id)} />
          </Box>
          {(logs[a.id] ?? []).length === 0 && (
            <Text mono dimColor>
              reading…
            </Text>
          )}
          {(logs[a.id] ?? []).map(line =>
            line.kind === 'task' ? (
              <Text mono dimColor wrap="truncate-end">
                task: {line.text}
              </Text>
            ) : line.kind === 'say' ? (
              <Text mono color={DS_TEXT} wrap="wrap">
                {line.text}
              </Text>
            ) : (
              <Box flexDirection="column">
                <Text mono color={DS_TEXT_MUTED} wrap="truncate-end">
                  <Text color={line.isOpen ? 'claude' : line.isError ? 'error' : 'success'}>{line.isOpen ? '▸' : line.isError ? '✕' : '✓'}</Text> {line.text}
                </Text>
                {line.isError && line.error && (
                  <Text mono color="error" dimColor wrap="wrap" maxLines={3}>
                    {'  → '}
                    {line.error}
                  </Text>
                )}
              </Box>
            ),
          )}
        </Box>
      ) : undefined

    // A child: one line under its parent, behind tree guides.
    const childRows = (parent: Item, guide: string): ReturnType<typeof rootRow>[] => {
      const children = sorted(kidsOf(parent.agent.id))

      return children.flatMap((child, i) => {
        const isLast = i === children.length - 1
        const a = child.agent
        const mood = health(a)
        const lead = `${guide}${isLast ? '└─' : '├─'}`

        return [
          <Box key={`ch-${a.id}`} flexDirection="row" gap={1} paddingLeft={2} marginTop={1} alignItems="center">
            <Text mono color={RAIL}>
              {lead}
            </Text>
            {agentMark(a, mood)}
            <Box flexGrow={1} flexShrink={1}>
              {layout === 'compact' ? (
                <Text bold={!isEndedMood(mood)} dimColor={isEndedMood(mood)} wrap="truncate-end">
                  {firstLine(a.description, 60)}
                </Text>
              ) : (
                <Text dimColor={isEndedMood(mood)} wrap="truncate-end">
                  <Text bold={!isEndedMood(mood)}>{firstLine(a.description, 60)}</Text>
                  <Text color={mood === 'needs-you' ? 'permission' : undefined} dimColor={mood !== 'needs-you'}>
                    {'  '}
                    {family(a.model)} · {tokens(a.totalTokens)} tok · {took(a)}
                    {shows('skills') && skillsOf(steps[a.id], logs[a.id]).length > 0 ? ` · skills: ${skillsOf(steps[a.id], logs[a.id]).join(', ')}` : ''} · ▸ {firstLine(actionOf(a), 80)}
                  </Text>
                </Text>
              )}
            </Box>
            <Box flexShrink={0}>
              <Button key={`view-${a.id}`} label={expanded[a.id] === true ? 'Close agent' : 'Open agent'} dimColor onPress={() => toggleInside($, a.id)}>
              <Text size="title" weight="bold">{expanded[a.id] === true ? '▾' : '▸'}</Text>
            </Button>
            </Box>
          </Box>,
          ...(expanded[a.id] === true ? [inlineSteps(a) as ReturnType<typeof rootRow>] : []),
          ...childRows(child, `${guide}${isLast ? '   ' : '│  '}`),
        ]
      })
    }

    const groups = GROUPS.map(name => ({ name, items: roots.filter(r => groupOf(r) === name) })).filter(g => g.items.length > 0)
    // A big run draws its most telling rows: every agent that needs you or is
    // in trouble, the first working ones, the last finished ones; the rest as "+N more".
    const rowsOf = (group: string): number => (group === 'DONE' ? DONE_ROWS : group === 'WORKING' ? WORKING_ROWS : Infinity)

    // Run progress: one dot per agent in the run, coloured by state.
    // Run progress in words: how many agents are in each state.
    const countBy = (moods: Health[]): number => runAgents.filter(a => moods.includes(health(a))).length
    const progress = [
      { n: countBy(['needs-you']), word: 'need you', color: 'permission' },
      { n: countBy(['stuck', 'looping', 'zombie']), word: 'stuck', color: 'warning' },
      { n: countBy(['ok', 'waiting']), word: 'working', color: DS_SAGE },
      { n: countBy(['done']), word: 'done', color: DS_SUCCESS },
      { n: countBy(['failed', 'killed']), word: 'failed', color: 'error' },
    ].filter(p => p.n > 0)

    // Tool stations over the run: calls, busy time, faults.
    // A failed call in words: who, what, and why.
    const failureText = (loop: string, s: Step): string =>
      `${firstLine(nameOf(loop), 28)}: ${asCommand(s.tool, s.detail)} → ${s.error ?? (s.outcome === 'denied' ? 'denied' : 'error (no message kept)')}`
    const stations = STATIONS.map(st => {
      const all = Object.entries(steps)
        .flatMap(([loop, list]) => list.map(s => ({ loop, s })))
        .filter(({ s }) => st.tools.includes(s.tool) && (snap.runStartedAt === undefined || s.startedAt >= snap.runStartedAt - 1000))
      const failed = all.filter(({ s }) => s.outcome === 'error' || s.outcome === 'denied')

      return {
        name: st.name,
        calls: all.length,
        busy: all.reduce((n, { s }) => n + ((s.endedAt ?? now) - s.startedAt), 0),
        faults: failed.length,
        failures: failed.map(({ loop, s }) => failureText(loop, s)),
      }
    }).filter(st => st.calls > 0)

    // The steps console: every loop's recent steps in one stream, newest last.
    const tagWidth = layout === 'compact' ? 6 : 12
    const consoleLines = [
      ...(steps[MAIN] ?? []).map(step => ({ step, agent: 'orchestrator', color: ORANGE })),
      ...snap.agents.flatMap(a => (steps[a.id] ?? []).map(step => ({ step, agent: a.description, color: modelColor(a.model) }))),
    ]
      .filter(l => !QUIET_TOOLS.includes(l.step.tool))
      .sort((x, y) => x.step.startedAt - y.step.startedAt)
      .slice(layout === 'compact' ? -8 : -14)
    const allTouched = Object.values(touched).flat()
    const written = [...new Set(allTouched.filter(t => t.isWrite).map(t => t.path))]
    const readCount = new Set(allTouched.filter(t => !t.isWrite).map(t => t.path)).size

    // 1. The run timeline: one bar per agent on a shared clock.
    const runIds = new Set(runAgents.map(a => a.id))
    const runTree = treeOf(snap.agents).filter(t => runIds.has(t.agent.id)).slice(0, 14)
    const runFrom = snap.runStartedAt ?? Math.min(now, ...runTree.map(t => t.agent.startTime))
    const runTo = snap.runEndedAt ?? now
    const bars = barsOf(runTree, steps, now, (a, state) => barColor(modelColor(a.model), state), health).map(b => {
      const a = runTree.find(t => t.agent.id === b.id)?.agent
      const state = a ? HEALTH_WORD[health(a)] : ''

      return {
        ...b,
        title: `${b.name}${a?.model ? ` · ${family(a.model)}` : ''} · started at ${elapsed(b.start - runFrom)}, ${b.isLive ? 'running for' : 'took'} ${elapsed(b.end - b.start)} · ${b.ticks.length} tool call${b.ticks.length === 1 ? '' : 's'}${state ? ` · ${state}` : ''}${(() => {
          const failed = (steps[b.id] ?? []).filter(st => st.outcome === 'error' || st.outcome === 'denied')

          return failed.length > 0 ? `\n${failed.length} failed:\n${failed.slice(-5).map(st => `• ${failureText(b.id, st)}`).join('\n')}` : ''
        })()}`,
      }
    })
    const svgWidth = Math.max(240, Math.min(640, columns * 7))
    const textWidth = Math.max(10, columns - (layout === 'compact' ? 12 : 20))
    // 2. Changed files, biggest first.
    const files = changedFiles(touched)
    const fileLimit = layout === 'compact' ? 3 : 6
    const totalAdded = files.reduce((n, f) => n + f.added, 0)
    const totalRemoved = files.reduce((n, f) => n + f.removed, 0)
    const shortPath = (p: string): string => p.split('/').slice(-2).join('/')
    // 3. Burn rate over the last minute, while the run is live.
    const burn = live.length > 0 && shows('burn') ? burnOf(burnSamples, now) : undefined
    // 6. Replay: stand on one tool call of the run and see that moment.
    // every call of the run, in order: only worked out where Replay can show
    const events = shows('replay') ? eventsOf(steps, [MAIN, ...runAgents.map(a => a.id)], runFrom) : []
    const isReplay = replay.isOn && events.length > 0 && shows('replay')
    const at = Math.min(Math.max(0, replay.index), events.length - 1)
    const event = isReplay ? events[at] : undefined
    const cursor = event?.step.startedAt
    const moment = cursor !== undefined ? momentOf(runAgents, steps, cursor) : []
    const goTo = (index: number) => update($, replayA, r => ({ ...r, index: Math.min(Math.max(0, index), events.length - 1) }))
    // 4. What happened while the pane was out of sight.
    const recap = seen.recapSince !== undefined && shows('away') ? recapOf(runAgents, seen.recapSince, health) : undefined
    const isAwayShown = recap !== undefined && !isRecapEmpty(recap)

    // Cost alerts in plain words; what they do is in Settings and on hover.
    const budgetLine =
      prefs.agentBudgetUsd > 0 || prefs.runBudgetUsd > 0
        ? `Cost alerts: when one agent passes ${prefs.agentBudgetUsd > 0 ? usd(prefs.agentBudgetUsd) : '(off)'} or a run passes ${prefs.runBudgetUsd > 0 ? usd(prefs.runBudgetUsd) : '(off)'}. Alerts only, nothing is stopped.`
        : 'Cost alerts are off.'

    // Settings: turn each part of the mod on or off, and set the cost alerts.
    if (expanded.settings === true) {
      const toggle = (key: string, isOnNow: boolean, change: (p: Prefs) => Prefs) => (
        <Button key={key} label={isOnNow ? 'On' : 'Off'} dimColor={!isOnNow} onPress={() => savePrefs($, change)} />
      )
      const row = (key: string, name: string, about: string, control: ReturnType<typeof toggle>) => (
        <Box key={`row-${key}`} flexDirection="row" gap={1} alignItems="center" paddingLeft={INDENT}>
          <Box flexDirection="column" flexGrow={1} flexShrink={1}>
            <Text bold>{name}</Text>
            <Text dimColor wrap="wrap">
              {about}
            </Text>
          </Box>
          <Box flexShrink={0}>{control}</Box>
        </Box>
      )
      const flip = (feature: Feature) => (p: Prefs): Prefs => ({
        ...p,
        off: (p.off ?? []).includes(feature) ? (p.off ?? []).filter(f => f !== feature) : [...(p.off ?? []), feature],
      })
      const money = (key: 'agentBudgetUsd' | 'runBudgetUsd', label: string, about: string) => (
        <Box key={`row-${key}`} flexDirection="row" gap={1} alignItems="center" paddingLeft={INDENT}>
          <Box flexDirection="column" flexGrow={1} flexShrink={1}>
            <Text bold>
              {label} <Text color={DS_ACCENT}>{prefs[key] > 0 ? usd(prefs[key]) : 'off'}</Text>
            </Text>
            <Text dimColor wrap="wrap">
              {about}
            </Text>
          </Box>
          <Box flexDirection="row" gap={1} flexShrink={0}>
            <Button key={`${key}-down`} label="−" dimColor onPress={() => savePrefs($, p => ({ ...p, [key]: Math.max(0, p[key] - BUDGET_STEP) }))} />
            <Button key={`${key}-up`} label="+" dimColor onPress={() => savePrefs($, p => ({ ...p, [key]: p[key] + BUDGET_STEP }))} />
          </Box>
        </Box>
      )

      return frame(
        'settings',
        <Box key="settings-head" flexDirection="row" gap={1} alignItems="center">
          <Box flexGrow={1} flexShrink={1}>
            <Text bold color={DS_ACCENT}>
              Settings
            </Text>
          </Box>
          <Button key="settings-done" label="Done" onPress={() => update($, expandedA, all => ({ ...all, settings: false }))} />
        </Box>,
        <Box flexDirection="column" gap={1}>
          <Text dimColor wrap="wrap">
            Choose what Subagent Zoo shows. Changes apply at once and are kept for your next sessions.
          </Text>

          <Box key="h-general" flexDirection="column">
            {divider('h-general')}
            <Text dimColor bold>
              GENERAL
            </Text>
          </Box>
          {row('simple', 'Simple view', 'Only the agents, each as its own animal with what it is doing. Everything else is off: the other sections, the band above the prompt, the status line, alerts and cost alerts. Turn it off to choose each part yourself.', toggle('toggle-simple', isSimpleView(prefs), p => ({ ...p, isSimple: !isSimpleView(p) })))}
          {row('auto', 'Open by itself', 'Opens this pane when Claude starts a subagent. If you close it during a run, it stays closed until the next run.', toggle('toggle-auto', prefs.isAutoOpen, p => ({ ...p, isAutoOpen: !p.isAutoOpen })))}
          {!isSimpleView(prefs) && row('notify', 'Desktop alerts', 'A system notification when an agent finishes, fails, gets stuck or needs you, and when a run ends. In-app messages show either way.', toggle('toggle-notify', prefs.isNotify, p => ({ ...p, isNotify: !p.isNotify })))}
          {!isSimpleView(prefs) && row(
            'look',
            'Agent look',
            'How each agent is drawn. Icons: one mark per state. Faces: a small face whose expression tells its state. Animals: each agent gets its own animal, with the same expressions. Faces and animals move a little, unless your system asks for less motion.',
            <Box flexDirection="row" gap={1}>
              {(['icons', 'faces', 'animals'] as const).map(l => (
                <Button key={`look-${l}`} label={l === 'icons' ? 'Icons' : l === 'faces' ? 'Faces' : 'Animals'} dimColor={look !== l} onPress={() => savePrefs($, p => withLook(p, l))} />
              ))}
            </Box>,
          )}

          {isSimpleView(prefs) ? (
            <Box key="simple-note" paddingLeft={INDENT}>
              <Text dimColor wrap="wrap">
                Simple view is on. Turn it off to choose the agent look, each part of the pane, desktop alerts and cost alerts.
              </Text>
            </Box>
          ) : (
            <Box key="full-settings" flexDirection="column" gap={1}>
          <Box key="h-parts" flexDirection="column">
            {divider('h-parts')}
            <Text dimColor bold>
              WHAT TO SHOW
            </Text>
          </Box>
          {FEATURES.map(f => row(f.id, f.name, f.about, toggle(`toggle-${f.id}`, shows(f.id), flip(f.id))))}

          <Box key="h-cost" flexDirection="column">
            {divider('h-cost')}
            <Text dimColor bold>
              COST ALERTS
            </Text>
          </Box>
          <Box key="cost-about" paddingLeft={INDENT}>
            <Text dimColor wrap="wrap">
              {BUDGET_ABOUT}
            </Text>
          </Box>
          {money('agentBudgetUsd', 'One agent', `Alert when a single agent's estimated cost passes this. Steps of ${usd(BUDGET_STEP)}; down to off.`)}
          {money('runBudgetUsd', 'One run', `Alert when all agents of one run together pass this. Steps of ${usd(BUDGET_STEP)}; down to off.`)}
            </Box>
          )}

          {divider('settings-foot')}
          <Text key="foot" dimColor>
            Subagent Zoo by <Text color={DS_ACCENT}>DevSpirit</Text>
          </Text>
        </Box>,
      )
    }

    // Simple view: the agents of this run as animals, one line each, children
    // indented under their parent; a small header with Settings; nothing else.
    if (isSimpleView(prefs)) {
      const ordered: Item[] = []
      const walk = (items: Item[]) => items.forEach(item => (ordered.push(item), walk(sorted(kidsOf(item.agent.id)))))
      walk(roots)
      const inRun = new Set(runAgents.map(r => r.id))
      const all = ordered.filter(t => inRun.has(t.agent.id))
      // the most urgent first (sorted above), at most SIMPLE_ROWS of them
      const shown = all.slice(0, SIMPLE_ROWS)

      return frame(
        'main',
        <Box key="simple-head" flexDirection="row" gap={1} alignItems="center">
          <Box flexGrow={1} flexShrink={1}>
            <Text bold color={DS_ACCENT}>
              Subagents{runAgents.length > 0 ? <Text dimColor bold={false}>{`  ${settled}/${runAgents.length} done`}</Text> : ''}
            </Text>
          </Box>
          <Button key="settings" label="Settings" dimColor onPress={() => update($, expandedA, all => ({ ...all, settings: true }))} />
        </Box>,
        <Box flexDirection="column" gap={1}>
          {shown.length === 0 && (
            <Text key="empty" dimColor>
              No subagents yet. They appear here as soon as Claude starts one.
            </Text>
          )}
          {shown.map(({ agent: a, depth }) => {
            const mood = health(a)

            return (
              <Box key={`simple-${a.id}`} flexDirection="row" gap={1} alignItems="center" paddingLeft={depth * 3}>
                {agentMark(a, mood)}
                <Box flexDirection="column" flexGrow={1} flexShrink={1}>
                  <Text bold dimColor={isEndedMood(mood)} wrap="truncate-end">
                    {firstLine(a.description, 80)}
                  </Text>
                  <Text dimColor wrap="truncate-end">
                    {firstLine(isEndedMood(mood) ? reasonOf(a) : actionOf(a), 100)}
                  </Text>
                </Box>
              </Box>
            )
          })}
          {all.length > shown.length && (
            <Text key="simple-more" dimColor>
              {`+${all.length - shown.length} more agents`}
            </Text>
          )}
        </Box>,
      )
    }

    // The header: stays at the top while what is under it scrolls.
    const header = (key: string) => (
    <Box key={key} flexDirection="row" gap={1} alignItems="center">
      {isTerminal && layout !== 'compact' && (
        <Box flexDirection="column">
          {conductorLines(tick, mainOpen !== undefined || live.length > 0).map(line => (
            <Text color={ORANGE} mono>
              {line}
            </Text>
          ))}
        </Box>
      )}
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        <Box flexDirection="row" gap={1} alignItems="center">
          <Box flexGrow={1} flexShrink={1}>
            <Box flexDirection="row" gap={1} alignItems="center">
              {icon('orchestrator', '✻', ORANGE)}
              <Text bold color={Svg ? DS_ACCENT : ORANGE}>
                Orchestrator
              </Text>
            </Box>
          </Box>
          {runAgents.length > 0 && (
            <Text dimColor>
              {settled}/{runAgents.length} settled
            </Text>
          )}
          <Button key="settings" label="Settings" dimColor onPress={() => update($, expandedA, all => ({ ...all, settings: true }))} />
        </Box>
        <Text color={isMainAsking ? 'permission' : undefined} dimColor={!isMainAsking}>
          {firstLine(quip, columns - 2)}
        </Text>
        {runAgents.length > 0 && (
          <Box flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
            <Text>
              {progress.map((p, i) => (
                <Text key={`pr-${p.word}`}>
                  {i > 0 ? <Text dimColor>{' · '}</Text> : ''}
                  <Text color={p.color}>{`${p.n} ${p.word === 'need you' && p.n === 1 ? 'needs you' : p.word}`}</Text>
                </Text>
              ))}
            </Text>
            <Text dimColor>run {runTime}</Text>
            {runCost > 0 && (
              <Text color={isRunOverBudget ? 'error' : undefined} dimColor={!isRunOverBudget}>
                {usd(runCost)}
                {isRunOverBudget ? ' over budget' : ''}
              </Text>
            )}
            {layout !== 'compact' && <Text dimColor>{tokens(runTokens)} tok</Text>}
            {hint('run', 'This run: agents by state, time since the first agent started, estimated cost, and all tokens the agents used (cache reads included).')}
          </Box>
        )}
        {burn && (
          <Box key="burn" flexDirection="row" gap={1} alignItems="center">
            <Text dimColor>
              {tokens(burn.tokPerMin)} tok/min{burn.usdPerHour > 0 ? ` · ${usd(burn.usdPerHour)}/h` : ''}
              {layout !== 'compact' && burn.spark ? <Text color={DS_ACCENT}>{` ${burn.spark}`}</Text> : ''}
            </Text>
            {hint('burn', 'Burn rate over the last minute: tokens per minute and estimated cost per hour if this pace goes on. Each bar is one second of new tokens.')}
          </Box>
        )}
      </Box>
    </Box>
    )
    return frame(
      'main',
      header('head'),
      <Box flexDirection="column" gap={1}>

        {isAwayShown && recap && (
          <Box key="away" flexDirection="column" backgroundColor={CONSOLE_BG} paddingX={1} paddingY={1}>
            <Box flexDirection="row" gap={1} alignItems="center">
              <Box flexGrow={1} flexShrink={1}>
                <Text bold color={DS_ACCENT}>
                  WHILE YOU WERE AWAY <Text dimColor bold={false}>{elapsed(now - (seen.recapSince ?? now))}</Text>
                </Text>
              </Box>
              {hint('away', 'What changed while this pane was out of sight for 30 seconds or more. "Got it" clears it.')}
              <Button key="away-ok" label="Got it" dimColor onPress={() => update($, seenA, s => ({ ...s, recapSince: undefined }))} />
            </Box>
            <Text>
              {[
                recap.done.length > 0 ? `✓ ${recap.done.length} done` : '',
                recap.failed.length > 0 ? `✕ ${recap.failed.length} failed` : '',
                recap.needing.length > 0 ? `? ${recap.needing.length} need${recap.needing.length === 1 ? 's' : ''} you` : '',
                recap.started > 0 ? `${recap.started} started` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {[...recap.needing.map(a => ({ a, mark: '?', color: 'permission' })), ...recap.failed.map(a => ({ a, mark: '✕', color: 'error' }))]
              .slice(0, 4)
              .map(({ a, mark, color }) => (
                <Box key={`away-${a.id}`} flexDirection="column">
                  <Text color={color} wrap="truncate-end">
                    {mark} {firstLine(a.description, 60)}
                  </Text>
                  <Text dimColor wrap="wrap" maxLines={2}>
                    {'  '}
                    {reasonOf(a)}
                  </Text>
                </Box>
              ))}
          </Box>
        )}

        {groups.length === 0 && (
          <Text key="empty" dimColor>
            No subagents yet. They appear here as soon as Claude starts one.
          </Text>
        )}
        {groups.map((g, gi) => (
          <Box key={`group-${g.name}`} flexDirection="column" gap={1}>
            <Box flexDirection="column">
              {/* the first section sits right under the header's own line, unless the away card is between them */}
              {(gi > 0 || isAwayShown) && divider(`group-${g.name}`)}
              <Box flexDirection="row" gap={1} alignItems="center">
                <Text color={GROUP_COLOR[g.name]} bold>
                  {g.name} <Text dimColor bold={false}>{g.items.length}</Text>
                </Text>
                {hint(`group-${g.name}`, GROUP_ABOUT[g.name])}
              </Box>
            </Box>
            {g.items.slice(0, rowsOf(g.name)).map(item => (
              <Box key={`node-${item.agent.id}`} flexDirection="column">
                {rootRow(item)}
                {inlineSteps(item.agent)}
                {childRows(item, '')}
              </Box>
            ))}
            {g.items.length > rowsOf(g.name) && (
              <Text key={`more-${g.name}`} dimColor>
                +{g.items.length - rowsOf(g.name)} more
              </Text>
            )}
          </Box>
        ))}

        {bars.length > 0 && shows('timeline') && (
          <Box key="timeline" flexDirection="column">
            {divider('timeline')}
            <Box flexDirection="row" gap={1} alignItems="center">
              <Text dimColor bold>
                TIMELINE <Text bold={false}>{elapsed(runTo - runFrom)}</Text>
              </Text>
              {hint('timeline', 'One bar per agent on one clock, children indented under their parent. Thin ticks are tool calls, red ones failed. The dashed line is now. Point at a bar for its details.')}
            </Box>
            {Svg ? (
              <Svg source={timelineSvg(bars, runFrom, runTo, svgWidth, cursor)} alt="run timeline" width={svgWidth} isInteractive />
            ) : (
              bars.map(b => (
                <Text key={`tl-${b.id}`} mono wrap="truncate-end">
                  <Text dimColor>{tagOf(`${' '.repeat(b.depth)}${b.name}`, layout === 'compact' ? 8 : 14)}</Text>{' '}
                  <Text color={b.color}>{timelineText(b, runFrom, runTo, textWidth, cursor)}</Text>
                </Text>
              ))
            )}
          </Box>
        )}

        {event && (
          <Box key="replay" flexDirection="column" backgroundColor={CONSOLE_BG} paddingX={1} paddingY={1}>
            <Box flexDirection="row" gap={1} flexWrap="wrap" marginBottom={1} alignItems="center">
              <Box flexGrow={1} flexShrink={1}>
                <Text bold color={DS_ACCENT}>
                  REPLAY{' '}
                  <Text dimColor bold={false}>
                    {at + 1}/{events.length} · {elapsed(event.step.startedAt - runFrom)}
                  </Text>
                </Text>
              </Box>
              {hint('replay', 'Replay: stand on one tool call of the run. The line shows that call and its result; the list shows what every other agent was doing at that moment. The timeline marks the moment.')}
              <Button key="replay-start" label="Start" dimColor onPress={() => goTo(0)} />
              <Button key="replay-back" label="◂" dimColor onPress={() => goTo(at - 1)} />
              <Button key="replay-next" label="▸" dimColor onPress={() => goTo(at + 1)} />
              <Button key="replay-end" label="End" dimColor onPress={() => goTo(events.length - 1)} />
            </Box>
            <Text wrap="truncate-end">
              <Text color={event.agentId === MAIN ? ORANGE : DS_ACCENT}>{firstLine(nameOf(event.agentId), 24)}</Text>{' '}
              {asCommand(event.step.tool, event.step.detail)}{' '}
              <Text color={event.step.outcome === 'error' ? 'error' : event.step.outcome === 'denied' ? 'warning' : 'success'}>
                {event.step.endedAt === undefined ? '▸' : OUTCOME_MARK[event.step.outcome ?? 'ok']}
              </Text>
              {event.step.endedAt !== undefined && event.step.endedAt - event.step.startedAt >= 1000 ? (
                <Text dimColor>{` ${elapsed(event.step.endedAt - event.step.startedAt)}`}</Text>
              ) : (
                ''
              )}
            </Text>
            {event.step.error && (
              <Text color="error" wrap="wrap" maxLines={3}>
                → {event.step.error}
              </Text>
            )}
            {moment.length > 0 && (
              <Text dimColor>
                at this moment: {moment.length} agent{moment.length === 1 ? '' : 's'} at work
              </Text>
            )}
            {moment.slice(0, 6).map(({ agent: a, step: s }) => (
              <Text key={`moment-${a.id}`} wrap="truncate-end" dimColor={a.id !== event.agentId}>
                {'  '}
                {firstLine(a.description, 22)} · {s ? asCommand(s.tool, s.detail) : 'thinking'}
              </Text>
            ))}
          </Box>
        )}

        {files.length > 0 && shows('files') && (
          <Box key="files" flexDirection="column">
            {divider('files')}
            <Box flexDirection="row" gap={1} alignItems="center">
              <Text dimColor bold>
                CHANGED FILES{' '}
                <Text bold={false}>
                  {files.length} · <Text color="success">+{totalAdded}</Text> <Text color="error">−{totalRemoved}</Text>
                </Text>
              </Text>
              {hint('files', 'Files the agents changed with the edit and write tools, once the change went through: lines added (+) and removed (−), and which agent changed each. ! means two running agents changed the same file. A failed or refused edit is not counted, and nor is a file changed by a shell command, which this mod cannot see.')}
            </Box>
            {files.slice(0, fileLimit).map(f => (
              <Text key={`file-${f.path}`} wrap="truncate-end" color={conflicts[f.path] ? 'warning' : undefined}>
                <Text color="success">{`+${f.added}`.padStart(5)}</Text> <Text color="error">{`−${f.removed}`.padEnd(5)}</Text> {shortPath(f.path)}
                {layout !== 'compact' ? <Text dimColor>{`  ${f.by.map(id => firstLine(nameOf(id), 20)).join(', ')}`}</Text> : ''}
                {conflicts[f.path] ? ' !' : ''}
              </Text>
            ))}
            {files.length > fileLimit && <Text dimColor>+{files.length - fileLimit} more</Text>}
            <Text key="files-shell" dimColor wrap="wrap">
              Changes made by shell commands are not counted here.
            </Text>
          </Box>
        )}

        {Object.keys(conflicts).length > 0 && (
          <Box key="conflicts" flexDirection="column">
            {Object.entries(conflicts).map(([path, who]) => (
              <Text color="warning">
                ! {path.split('/').slice(-2).join('/')} edited by {who.map(nameOf).join(' and ')}
              </Text>
            ))}
          </Box>
        )}

        {stations.length > 0 && shows('tools') && divider('tools')}
        {stations.length > 0 && shows('tools') && (
          <Box key="stations" flexDirection="row" gap={2} flexWrap="wrap" alignItems="center">
            <Text dimColor bold>
              TOOLS
            </Text>
            {hint('tools', 'Tool calls in this run by kind: how many, time spent in them, and how many failed or were denied.')}
            {stations.map(st => (
              <Box key={`st-${st.name}`} flexDirection="row" gap={1} alignItems="center">
                {Svg &&
                  icon(
                    st.name as IconName,
                    '',
                    undefined,
                    `${st.name}: ${st.calls} call${st.calls === 1 ? '' : 's'}, ${elapsed(st.busy)} spent in total${st.faults > 0 ? `, ${st.faults} failed or denied` : ''}`,
                  )}
                <Text dimColor>
                  {st.name} {st.calls}
                  {st.busy >= 1000 ? ` · ${elapsed(st.busy)}` : ''}
                  {st.faults > 0 ? ' ·' : ''}
                </Text>
                {st.faults > 0 &&
                  (Svg ? (
                    <Svg
                      key={`fails-${st.name}`}
                      source={badgeSvg(`${st.faults} ✕`, '#F87171', `${st.faults} failed ${st.name} call${st.faults === 1 ? '' : 's'}:\n${st.failures.slice(-8).map(f => `• ${f}`).join('\n')}`)}
                      alt={`${st.faults} failed: ${st.failures.join('; ')}`}
                      height={18}
                      isInteractive
                    />
                  ) : (
                    <Button key={`fails-${st.name}`} label={`${st.faults} ✕`} onPress={() => update($, expandedA, all => ({ ...all, [`fails-${st.name}`]: !all[`fails-${st.name}`] }))} />
                  ))}
              </Box>
            ))}
          </Box>
        )}
        {shows('tools') &&
          stations
            .filter(st => st.faults > 0 && expanded[`fails-${st.name}`] === true)
            .map(st => (
              <Box key={`fails-list-${st.name}`} flexDirection="column" backgroundColor={CONSOLE_BG} paddingX={1}>
                <Text bold color="error">
                  Failed {st.name} calls
                </Text>
                {st.failures.slice(-8).map((f, i) => (
                  <Text key={`fail-${st.name}-${i}`} wrap="wrap">
                    ✕ {f}
                  </Text>
                ))}
              </Box>
            ))}

        {expanded.all === true && shows('steps') && (
          <Box key="details" flexDirection="column">
            {divider('details')}
            <Box flexDirection="column" backgroundColor={CONSOLE_BG} paddingX={1}>
              {consoleLines.length === 0 && (
                <Text mono dimColor>
                  no steps yet
                </Text>
              )}
              {consoleLines.map(({ step: s, agent, color }) => {
                const isOpen = s.endedAt === undefined
                const spent = isOpen ? 0 : (s.endedAt ?? 0) - s.startedAt

                return (
                  <Text mono color={DS_TEXT_MUTED}>
                    <Text color={isOpen ? 'claude' : s.outcome === 'error' ? 'error' : s.outcome === 'denied' ? 'warning' : 'success'}>
                      {isOpen ? '▸' : OUTCOME_MARK[s.outcome ?? 'ok']}
                    </Text>{' '}
                    <Text color={color}>{tagOf(agent, tagWidth)}</Text> {firstLine(asCommand(s.tool, s.detail), Math.max(10, columns - tagWidth - 12))}
                    {spent >= 1000 ? <Text dimColor>{` ${elapsed(spent)}`}</Text> : ''}
                    {s.error ? <Text color="error" dimColor>{` → ${firstLine(s.error, 80)}`}</Text> : ''}
                  </Text>
                )
              })}
            </Box>
            <Text dimColor>
              {readCount} file{readCount === 1 ? '' : 's'} read · {written.length} written
            </Text>
          </Box>
        )}

        {expanded.past === true && shows('past') && (
          <Box key="past" flexDirection="column">
            {divider('past')}
            <Box flexDirection="row" gap={1} alignItems="center">
              <Text dimColor bold>
                PAST RUNS <Text bold={false}>{pastRuns.length}</Text>
              </Text>
              {hint('past', 'The last 10 finished runs, newest first, kept across sessions: how long ago, agents, run time, tokens, estimated cost, failures, and the costliest agent.')}
            </Box>
            {pastRuns.length === 0 && <Text dimColor>No finished runs yet. Each run is kept here when its last agent settles.</Text>}
            {pastRuns.map((r, i) => (
              <Text key={`run-${r.startedAt}-${i}`} wrap="truncate-end">
                <Text dimColor>{`${ago(now - r.endedAt)} ago`.padEnd(9)}</Text>
                {r.agents} agent{r.agents === 1 ? '' : 's'} · {elapsed(r.endedAt - r.startedAt)} · {tokens(r.tokens)} tok
                {r.usd > 0 ? ` · ${usd(r.usd)}` : ''}
                {r.failed > 0 ? <Text color="error">{` · ${r.failed} failed`}</Text> : ''}
                {layout === 'wide' && r.top ? <Text dimColor>{`  most: ${firstLine(r.top, 30)}`}</Text> : ''}
              </Text>
            ))}
          </Box>
        )}

        {divider('foot')}
        <Box key="prefs" flexDirection="row" gap={1} flexWrap="wrap" alignItems="center">
          {e.props.view.agentId !== undefined && (
            <Button key="view-main" label="‹ Back to main" onPress={() => showTranscript($, undefined)} />
          )}
          {shows('steps') && (
            <Button
              key="toggle-details"
              label={expanded.all === true ? 'Hide steps' : 'Steps & files'}
              onPress={() => update($, expandedA, all => ({ ...all, all: !all.all }))}
            />
          )}
          {events.length > 0 && shows('replay') && (
            <Button
              key="toggle-replay"
              label={replay.isOn ? 'Close replay' : 'Replay'}
              onPress={() => update($, replayA, r => ({ isOn: !r.isOn, index: r.isOn ? r.index : events.length - 1 }))}
            />
          )}
          {shows('past') && (
            <Button
              key="toggle-past"
              label={expanded.past === true ? 'Hide past runs' : 'Past runs'}
              onPress={() => update($, expandedA, all => ({ ...all, past: !all.past }))}
            />
          )}
        </Box>
        <Box key="budget" flexDirection="row" gap={1} alignItems="center">
          <Text dimColor wrap="wrap">
            {budgetLine}
          </Text>
          {hint('budget', BUDGET_ABOUT)}
        </Box>
        <Text key="foot" dimColor>
          Subagent Zoo by <Text color={DS_ACCENT}>DevSpirit</Text>
        </Text>
      </Box>,
    )
  })
}
