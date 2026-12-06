export type Step = {
  id: string
  tool: string
  detail: string
  startedAt: number
  endedAt?: number
  outcome?: 'ok' | 'error' | 'denied'
  /** Why it failed: the error text the model read, or the reason it was denied. */
  error?: string
}

export type Ask = { tool: string; since: number }

/** A file a loop read or wrote; lines added and removed by its writes. */
export type Touch = { path: string; isWrite: boolean; added?: number; removed?: number }

/** The run's totals at one poll, for the burn rate. */
export type BurnSample = { at: number; tokens: number; usd: number }

/** Whether the pane is in sight: when it was last hidden, and the recap's start. */
export type Seen = { wasShown: boolean; hiddenAt?: number; recapSince?: number }

export type AgentView = {
  id: string
  parentId?: string
  type: string
  description: string
  label: string
  status: string
  startTime: number
  model?: string
  effort?: string
  tokenCount: number
  totalTokens: number
  tokenSamples: number[]
  contextWindowSize?: number
  usd?: number
  lastActiveAt: number
  endedAt?: number
}

export type Snapshot = {
  at: number
  agents: AgentView[]
  sessionUsd?: number
  runStartedAt?: number
  runEndedAt?: number
}

/** One line of an agent's own conversation, for the inside view. */
export type LogLine = { kind: 'task' | 'say' | 'tool'; text: string; isError?: boolean; isOpen?: boolean; error?: string }

export type Prefs = { isAutoOpen: boolean; isNotify: boolean; agentBudgetUsd: number; runBudgetUsd: number; isFaces: boolean; look?: Look; isSimple?: boolean; off: Feature[] }

/** How each agent is drawn: state icons, faces, or animals (one per agent, faces by state). */
export type Look = 'icons' | 'faces' | 'animals'

/** A part of the mod a person can turn off in Settings. */
export type Feature = 'band' | 'status' | 'timeline' | 'files' | 'burn' | 'away' | 'replay' | 'past' | 'skills' | 'tools' | 'steps' | 'hints'

/** A finished run, kept across sessions: when, how many agents, failures, tokens, cost, the costliest agent. */
export type RunSummary = { startedAt: number; endedAt: number; agents: number; failed: number; tokens: number; usd: number; top: string }

/** Replay: on or off, and which tool call of the run it stands on. */
export type Replay = { isOn: boolean; index: number }

declare module 'claude-code' {
  interface PluginState {
    'subagent-zoo': {
      snap: Shaped<Snapshot>
      steps: Shaped<Record<string, Step[]>>
      counts: Shaped<Record<string, number>>
      touched: Shaped<Record<string, Touch[]>>
      expanded: Shaped<Record<string, boolean>>
      prefs: Shaped<Prefs>
      asks: Shaped<Record<string, Ask>>
      alerted: Shaped<string[]>
      logs: Shaped<Record<string, LogLine[]>>
      burn: Shaped<BurnSample[]>
      seen: Shaped<Seen>
      replay: Shaped<Replay>
      runs: Shaped<RunSummary[]>
      scroll: Shaped<Record<string, number>>
      isClosedThisRun: boolean
    }
  }
}
