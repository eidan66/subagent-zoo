import type { AgentInfo, SessionUsage } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

import type { AgentView, Step } from '../types'
import { conductorLines, halfBlocks, modelColor } from './pixels'
import { badgeSvg, iconSvg, infoSvg } from './icons'
import { budgetAlerts, clean, conflictsOf, describeCall, redact, safeText, healthOf, isLooping, layoutOf, totalTokensOf, treeOf } from './logic'
import { estimateRows, nextOffset } from './frame'
import { applyOps } from './queue'
import { AWAY_MS, agentTypeOf, barsOf, burnOf, changeOf, changedFiles, ago, eventsOf, ANIMALS, animalOf, animalSvg, animalsFor, animalText, faceSvg, faceText, outcomeOf, skillsOf, summaryOf, isRecapEmpty, mergeTouch, momentOf, recapOf, seenStep, timelineSvg, timelineText } from './watching'

// The test realm has timers; the module's types do not declare them.
declare const setTimeout: (run: (value?: unknown) => void, ms: number) => unknown

const NOW = 1_000_000_000

const agent = (over: Partial<AgentView>): AgentView => ({
  id: 'a1',
  type: 'Explore',
  description: 'find auth code',
  label: 'find auth code',
  status: 'running',
  startTime: NOW - 120_000,
  tokenCount: 5000,
  totalTokens: 5000,
  tokenSamples: [1000, 2000, 3000, 5000],
  lastActiveAt: NOW,
  ...over,
})

const step = (over: Partial<Step>): Step => ({ id: 's', tool: 'Read', detail: 'reading a.ts', startedAt: NOW - 1000, ...over })

test('health: ok, stuck, zombie, done', async () => {
  expect(healthOf(agent({}), [], NOW)).toBe('ok')
  expect(healthOf(agent({ tokenSamples: Array(12).fill(900) }), [], NOW)).toBe('stuck')
  expect(healthOf(agent({}), [step({ tool: 'Bash', detail: '$ sleep', startedAt: NOW - 6 * 60_000 })], NOW)).toBe('stuck')
  expect(healthOf(agent({ lastActiveAt: NOW - 11 * 60_000 }), [], NOW)).toBe('zombie')
  expect(healthOf(agent({ status: 'completed' }), [], NOW)).toBe('done')
})

test('health: needs you after a lasting ask, looping on repeats', async () => {
  expect(healthOf(agent({}), [], NOW, NOW - 1000)).toBe('ok')
  expect(healthOf(agent({}), [], NOW, NOW - 3000)).toBe('needs-you')
  const same = Array.from({ length: 4 }, (_, i) => step({ id: `s${i}`, endedAt: NOW - 500, outcome: 'error' }))
  expect(isLooping(same)).toBe(true)
  expect(healthOf(agent({}), same, NOW)).toBe('looping')
  expect(isLooping([...same.slice(1), step({ id: 'x', detail: 'reading b.ts', endedAt: NOW })])).toBe(false)
})

test('total tokens add every request, not the last', async () => {
  const usage = [
    { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 },
    { input_tokens: 200, output_tokens: 70, cache_read_input_tokens: 1100, cache_creation_input_tokens: 30 },
  ]
  expect(totalTokensOf(usage)).toBe(2550)
  expect(totalTokensOf(undefined)).toBe(0)
})

test('budget alerts once per agent and once per run', async () => {
  const agents = [agent({ id: 'a', description: 'big', usd: 1.5 }), agent({ id: 'b', description: 'small', usd: 0.2 })]
  const first = budgetAlerts(agents, 'r1', 1, 1.5, [])
  expect(first.map(a => a.key).join()).toBe('agent-a,run-r1')
  expect(first[1]?.text).toContain('most: big')
  expect(budgetAlerts(agents, 'r1', 1, 1.5, first.map(a => a.key))).toHaveLength(0)
  expect(budgetAlerts(agents, 'r1', 0, 0, [])).toHaveLength(0)
})

test('layout follows the pane width', async () => {
  expect(layoutOf(36)).toBe('compact')
  expect(layoutOf(60)).toBe('regular')
  expect(layoutOf(90)).toBe('wide')
})

test('tree puts children under their parent', async () => {
  const tree = treeOf([agent({ id: 'kid', parentId: 'p' }), agent({ id: 'p' }), agent({ id: 'other' })])
  expect(tree.map(t => `${t.agent.id}:${t.depth}`).join(',')).toBe('p:0,kid:1,other:0')
})

test('conflicts: two live loops writing one file', async () => {
  const touched = {
    a1: [{ path: '/x/a.ts', isWrite: true }],
    a2: [{ path: '/x/a.ts', isWrite: true }, { path: '/x/b.ts', isWrite: false }],
    gone: [{ path: '/x/b.ts', isWrite: true }],
  }
  expect(Object.keys(conflictsOf(touched, ['a1', 'a2'])).join()).toBe('/x/a.ts')
})

test('describeCall reads the input', async () => {
  expect(describeCall('Read', { file_path: '/repo/src/app.ts' })).toBe('reading src/app.ts')
  expect(describeCall('Bash', { command: 'npm test' })).toBe('$ npm test')
  expect(describeCall('Bash', { command: 'S=/tmp/x; mkdir -p $S', description: 'Compare token use' })).toBe('running: Compare token use')
  expect(describeCall('Bash', { command: 'cd /Users/me/.claude/dev-mods/x && ls' })).toBe('$ cd …/dev-mods/x && ls')
})

const live: AgentInfo = {
  id: 'a1',
  description: 'find auth code',
  type: 'Explore',
  status: 'running',
  kind: 'local_agent',
  taskStatus: 'running',
  label: 'Searching for auth',
  startTime: NOW - 42_000,
  cwd: '/',
  model: 'claude-haiku-5-5',
  contextWindowSize: 200_000,
  tokenCount: 20_000,
  tokenSamples: [10_000, 20_000],
  hasRow: true,
  usage: [
    { input_tokens: 15_000, output_tokens: 5_000, cache_read_input_tokens: 400_000, cache_creation_input_tokens: 0, model: 'claude-haiku-5-5' },
  ],
  cost: { usd: 0.12 },
}

const paneAt = (bodyColumns: number) =>
  ({
    plugin: 'subagent-zoo',
    component: 'Pane',
    requestId: 'subagent-zoo',
    props: {
      title: 'Subagents',
      isFocused: false,
      bodyColumns,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 40 },
      view: {},
    },
  }) as const

const BAND = {
  plugin: 'subagent-zoo',
  component: 'AbovePrompt',
  surface: 'desktop',
  props: { hasSurvey: false, isCollapsed: false, isWorking: true, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
type On = Parameters<Extract<Parameters<typeof test>[1], Function>>[1]

// the full view unless a test says otherwise; Simple view is the default for a new person
let storedPrefs: unknown = { isSimple: false }
let storedRuns: unknown
// what a test watches of the status line and the poll timer
let seenStatus: ((text: unknown) => void) | undefined
let seenEvery: ((e: unknown) => void) | undefined
// a test on the kit's own clock (mock.clock) leaves the clock hooks to it
let isKitClock = false

/** Long enough for the (stubbed) short waits to pass. */
const settle = (): Promise<void> => new Promise<void>(done => setTimeout(() => done(), 150))
const engine = (on: On, clock: { t: number }, agents: AgentInfo[] = [live], toasts: string[] = [], toolAnswer?: (e: unknown) => unknown) => {
  on('command.register', () => ({ value: { command: 'subagents' } }))
  on('store.get', (_, args) => {
    const key = (args as { key?: string }).key

    return { value: key === 'prefs' ? storedPrefs : key === 'runs' ? storedRuns : undefined }
  })
  on('ui.status', (_, text) => {
    seenStatus?.(text)

    return { value: undefined }
  })
  on('ui.toast', (_, text) => {
    toasts.push(JSON.stringify(text))

    return { value: undefined }
  })
  const isOwnClock = !isKitClock
  isKitClock = false
  if (isOwnClock) {
    on('clock.every', (_, e) => {
      seenEvery?.(e)

      return { value: undefined }
    })
    // the batch of tool-call notes is written after a real short wait, as in the app
    on('clock.sleep', async () => {
      await new Promise(done => setTimeout(done, 50))

      return { value: undefined }
    })
    on('clock.now', () => ({ value: clock.t }))
  }
  on('agent.list', () => ({ value: agents }))
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, rateLimits: [], cost: { usd: 1.25 } } as unknown as SessionUsage }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', (_, e) => (toolAnswer ? toolAnswer(e) : { result: {} }) as { result: Record<string, never> })
}

test('the pane shows the orchestrator and a live subagent, on every surface', async ($, on) => {
  engine(on, { t: NOW })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...paneAt(90), surface })
    expect((await ui.find({ type: 'Text', text: /settled/ }))?.text).toBe('0/1 settled')
    expect((await ui.find({ type: 'Text', text: /^WORKING/ }))?.text).toBe('WORKING 1')
    expect((await ui.find({ type: 'Text', text: /^find auth code$/ }))?.text).toBe('find auth code')
    expect((await ui.find({ type: 'Text', text: /delegating to 1 agent/ }))?.text).toBe('delegating to 1 agent')
    expect((await ui.find({ type: 'Text', text: /^1 working$/ }))?.text).toBe('1 working')
    expect((await ui.find({ type: 'Text', text: /^run / }))?.text).toBe('run 0:42')
    // the whole run's tokens (420k), not the last request (20k)
    expect((await ui.find({ type: 'Text', text: /haiku-5-5/ }))?.text).toContain('420k tok')
    // the pixel conductor on the terminal only
    const blocks = await ui.find({ type: 'Text', text: /▀|▄|█/ })
    expect(blocks === undefined).toBe(surface !== 'terminal')
    expect((await ui.find({ type: 'Text', text: /by DevSpirit/ }))?.text).toContain('Subagent Zoo by DevSpirit')
    // our own icons where the surface draws Svg; text marks on the terminal
    const icons = await ui.findAll({ type: 'Svg' })
    const alts = icons.map(i => String(i.props.alt))
    expect(alts.filter(alt => !alt.startsWith('about:')).join(',')).toBe(surface === 'terminal' ? '' : 'orchestrator,Working: Searching for auth,run timeline')
    // hover text: the state icon says why, and the ⓘ marks explain the numbers
    expect(icons.find(i => i.props.alt === 'Working: Searching for auth')?.props.isInteractive).toBe(surface === 'terminal' ? undefined : true)
    expect(alts.filter(alt => alt.startsWith('about:')).length).toBe(surface === 'terminal' ? 0 : 4)
    // the cost alert line in plain words, the credit on its own line
    expect((await ui.find({ type: 'Text', text: /^Cost alerts/ }))?.text).toBe('Cost alerts: when one agent passes ~$1.00 or a run passes ~$5.00. Alerts only, nothing is stopped.')
    await ui.unmount()
  }
})

test('a narrow pane keeps the rows short', async ($, on) => {
  engine(on, { t: NOW })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...paneAt(36), surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /▀|▄|█/ })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /tok/ }))?.text).toBe('haiku · 420k tok · 0:42')
  expect((await ui.find({ type: 'Text', text: /^find auth code$/ }))?.text).toBe('find auth code')
  await ui.unmount()
})

test('a call that starts running at once is never "needs you"', async ($, on) => {
  const clock = { t: NOW }
  const statuses: string[] = []
  seenStatus = text => statuses.push(JSON.stringify(text))
  engine(on, clock, [live], [], async () => {
    clock.t = NOW + 5000
    await settle()
    await settle()

    return { result: {} }
  })
  // the engine runs the call: its tool.run comes before the wait is over
  on('tool.run', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await Promise.all([
    $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1', tool_use_id: 't9' } as unknown as Parameters<typeof $.tool.call>[0]),
    $.tool.run({ tool: 'Bash', command: 'ls', agentId: 'a1', tool_use_id: 't9' } as unknown as Parameters<typeof $.tool.run>[0]),
  ])
  seenStatus = undefined
  expect(statuses.join()).not.toContain('needs you')
})

/** The engine asks the person about every call, and the answer (yes) comes a minute on. */
function askThePerson(on: On, clock: ReturnType<typeof mock.clock>): void {
  on('tool.check', () => ({ decision: 'ask' as const }))
  on('classic.PermissionRequest', () => clock.sleep(60_000).then(() => ({ decision: { behavior: 'allow' as const } })))
}

test('a call not running after a moment is "needs you" in the pane, band and status line, until it runs', async ($, on) => {
  isKitClock = true
  const clock = mock.clock(on, { now: NOW })
  const statuses: string[] = []
  seenStatus = text => statuses.push(JSON.stringify(text))
  engine(on, { t: NOW }, [live])
  askThePerson(on, clock)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const call = $.tool.call({ tool: 'Bash', command: 'rm -rf build', agentId: 'a1' })
  await clock.advance(5000)

  const pane = await $.ui.mount({ ...paneAt(60), surface: 'desktop' })
  expect((await pane.find({ type: 'Text', text: /waiting for your OK/ }))?.text).toContain('Bash')
  expect((await pane.find({ type: 'Text', text: /^NEEDS YOU/ }))?.text).toBe('NEEDS YOU 1')
  await pane.unmount()
  const band = await $.ui.mount(BAND)
  expect((await band.find({ type: 'Text', text: /needs you/ }))?.text).toBe('? find auth code needs you')
  await band.unmount()
  expect(statuses.join()).toContain('1 needs you')

  // the person said yes: the call ran and ended, and "needs you" is gone
  await clock.advance(60_000)
  await call
  const after = await $.ui.mount({ ...paneAt(60), surface: 'desktop' })
  expect(await after.find({ type: 'Text', text: /^NEEDS YOU/ })).toBeUndefined()
  await after.unmount()
  seenStatus = undefined
})

test('the band stays out of the way with no live agents', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })

  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, isWorking: false } })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('engine')
  await ui.unmount()
})

test('the band sums up a live run', async ($, on) => {
  engine(on, { t: NOW })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /subagent/ }))?.text).toBe('1 subagent')
  expect((await ui.find({ type: 'Text', text: /\$0\.12/ }))?.text).toBe('~$0.12')
  await ui.unmount()
})

test('conductor and model colours', async () => {
  expect(halfBlocks(['#.#.', '##..']).join('|')).toBe('█▄▀ ')
  expect(conductorLines(0, true)).toHaveLength(3)
  expect(conductorLines(0, true).join()).not.toBe(conductorLines(1, true).join())
  expect(modelColor('claude-opus-5-5')).toBe('#D97757')
  expect(modelColor('claude-haiku-5-5')).toBe('#C6DBBD')
})

test('nested subagents: a child stays under its parent, even when it has a problem', async ($, on) => {
  const parent: AgentInfo = { ...live, id: 'p1', description: 'plan the refactor', label: 'plan the refactor' }
  const child: AgentInfo = { ...live, id: 'c1', parentId: 'p1', description: 'scan the tests', label: 'scan the tests' }
  const other: AgentInfo = { ...live, id: 'o1', description: 'read the docs', label: 'read the docs', startTime: NOW - 10_000 }
  isKitClock = true
  const clock = mock.clock(on, { now: NOW })
  engine(on, { t: NOW }, [other, parent, child])
  askThePerson(on, clock)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // the child waits on a permission: its whole group moves to the top
  const call = $.tool.call({ tool: 'Bash', command: 'rm -rf build', agentId: 'c1' })
  await clock.advance(5000)

  for (const columns of [36, 90]) {
    const ui = await $.ui.mount({ ...paneAt(columns), surface: 'desktop' })
    const names = await ui.findAll({ type: 'Text', text: /^(plan the refactor|scan the tests|read the docs)$/ })
    expect(names.map(n => n.text).join(' > ')).toBe('plan the refactor > scan the tests > read the docs')
    expect((await ui.find({ type: 'Text', text: /settled/ }))?.text).toBe('0/3 settled')
    expect((await ui.find({ type: 'Text', text: /^NEEDS YOU/ }))?.text).toBe('NEEDS YOU 1')
    expect((await ui.find({ type: 'Text', text: /^└─$/ }))?.text).toBe('└─')
    await ui.unmount()
  }
  await clock.advance(60_000)
  await call
})

test('steps & files: one console for every loop, newest last, plumbing hidden', async ($, on) => {
  const clock = { t: NOW }
  engine(on, clock)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: '/repo/src/auth.ts', agentId: 'a1' })
  clock.t = NOW + 2000
  await $.tool.call({ tool: 'Bash', command: 'ls /Users/me/projects/site/app' })
  // an internal tool, unknown to the typed tool list
  await $.tool.call({ tool: 'SubagentHandback', agentId: 'a1' } as unknown as Parameters<typeof $.tool.call>[0])

  const ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  await ui.press({ key: 'toggle-details' })
  const lines = await ui.findAll({ type: 'Text', text: /^[✓✕⊘] / })
  expect(lines.map(l => l.text).join('\n')).toBe('✓ find auth c… cat src/auth.ts\n✓ orchestrator $ ls …/site/app')
  expect((await ui.find({ type: 'Text', text: /files? read/ }))?.text).toBe('1 file read · 0 written')
  expect((await ui.find({ type: 'Text', text: /^Shell 1/ }))?.text).toBe('Shell 1')
  await ui.unmount()
})

test('an allowed call that runs long is not "needs you"', async ($, on) => {
  const clock = { t: NOW }
  engine(on, clock)
  on('tool.run', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // allowed at once: it starts running, so it never waits on the person
  await $.tool.run({ tool: 'Agent', description: 'x', prompt: 'y', agentId: 'a1', tool_use_id: 't1' } as unknown as Parameters<typeof $.tool.run>[0])
  await settle()
  clock.t = NOW + 5000

  const pane = await $.ui.mount({ ...paneAt(60), surface: 'desktop' })
  expect(await pane.find({ type: 'Text', text: /^NEEDS YOU/ })).toBeUndefined()
  expect((await pane.find({ type: 'Text', text: /^WORKING/ }))?.text).toBe('WORKING 1')
  await pane.unmount()
})

test('a child the engine stops listing stays, settled, under its parent', async ($, on) => {
  const parent: AgentInfo = { ...live, id: 'p1', description: 'plan the refactor', label: 'plan' }
  const child: AgentInfo = { ...live, id: 'c1', parentId: 'p1', description: 'scan the tests', label: 'scan' }
  const listing = { agents: [parent, child] }
  const clock = { t: NOW }
  engine(on, clock, listing.agents)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  listing.agents.splice(1, 1) // the engine drops the finished child
  clock.t = NOW + 2000
  await $.command.run({ command: 'subagents', args: '' } as unknown as Parameters<typeof $.command.run>[0])

  const ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^scan the tests$/ }))?.text).toBe('scan the tests')
  expect((await ui.find({ type: 'Text', text: /settled/ }))?.text).toBe('1/2 settled')
  await ui.unmount()
})

test('› opens the agent inside the pane: task, words, tool calls; Full transcript says why it cannot', async ($, on) => {
  const toasts: string[] = []
  engine(on, { t: NOW }, [live], toasts)
  on('ui.view', () => ({ value: { deny: 'no agent view on this surface.' } }))
  on('session.messages', () => ({
    value: [
      { role: 'user', text: 'Find the auth code', toolUses: [] },
      {
        role: 'assistant',
        text: 'Looking at the auth module first.',
        toolUses: [
          { tool_use_id: 't1', tool: 'Read', input: { file_path: '/repo/src/auth.ts' }, text: 'ok' },
          { tool_use_id: 't2', tool: 'Bash', input: { command: 'npm test' }, text: 'fail', isError: true },
          { tool_use_id: 't3', tool: 'Grep', input: { pattern: 'token' } },
        ],
      },
    ],
  }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  expect(await ui.find({ type: 'Button', text: /Back to main/ })).toBeUndefined()
  await ui.press({ key: 'view-a1' })
  expect((await ui.find({ type: 'Text', text: /^task:/ }))?.text).toBe('task: Find the auth code')
  expect((await ui.find({ type: 'Text', text: /^Looking/ }))?.text).toBe('Looking at the auth module first.')
  const calls = await ui.findAll({ type: 'Text', text: /^[✓✕▸] (cat|\$|grep)/ })
  expect(calls.map(c => c.text).join('|')).toBe('▸ grep "token"|✓ cat src/auth.ts|✕ $ npm test|▸ grep "token"')
  await ui.press({ key: 'hide-a1' })
  expect(await ui.find({ type: 'Text', text: /^task:/ })).toBeUndefined()
  await ui.press({ key: 'view-a1' })
  await ui.press({ key: 'view-a1' })
  expect(await ui.find({ type: 'Text', text: /^task:/ })).toBeUndefined()
  await ui.press({ key: 'view-a1' })
  await ui.press({ key: 'full-a1' })
  expect(toasts.join()).toContain('no agent view on this surface.')
  await ui.unmount()
})

test('changed files: lines added and removed per file, summed across calls and loops', async () => {
  expect(changeOf('Edit', { old_string: 'a\nb', new_string: 'a\nb\nc' })).toEqual({ added: 3, removed: 2 })
  expect(changeOf('Write', { content: 'x\ny' })).toEqual({ added: 2, removed: 0 })
  expect(changeOf('MultiEdit', { edits: [{ old_string: 'a', new_string: 'b\nc' }, { old_string: 'd', new_string: '' }] })).toEqual({ added: 2, removed: 2 })
  expect(changeOf('Read', { file_path: '/x' })).toBeUndefined()
  const edit = { path: '/x/a.ts', isWrite: true }
  const once = mergeTouch([{ path: '/x/a.ts', isWrite: false }], edit, { added: 3, removed: 1 })
  const twice = mergeTouch(once, edit, { added: 2, removed: 0 })
  expect(twice).toEqual([{ path: '/x/a.ts', isWrite: true, added: 5, removed: 1 }])
  const files = changedFiles({ a1: twice, a2: [{ path: '/x/a.ts', isWrite: true, added: 1, removed: 1 }, { path: '/x/b.ts', isWrite: false }] })
  expect(files).toEqual([{ path: '/x/a.ts', added: 6, removed: 2, by: ['a1', 'a2'] }])
})

test('burn rate over the last minute', async () => {
  const samples = [
    { at: NOW - 90_000, tokens: 0, usd: 0 },
    { at: NOW - 60_000, tokens: 10_000, usd: 0.1 },
    { at: NOW, tokens: 40_000, usd: 0.4 },
  ]
  const burn = burnOf(samples, NOW)
  expect(Math.round(burn?.tokPerMin ?? 0)).toBe(30_000)
  expect((burn?.usdPerHour ?? 0).toFixed(2)).toBe('18.00')
  expect(burnOf(samples.slice(-1), NOW)).toBeUndefined()
})

test('while you were away: a recap only after a real absence', async () => {
  const shown = seenStep({ wasShown: false }, true, NOW)
  expect(shown.recapSince).toBeUndefined()
  const hidden = seenStep(shown, false, NOW + 1000)
  expect(hidden.hiddenAt).toBe(NOW + 1000)
  expect(seenStep(hidden, true, NOW + 5000).recapSince).toBeUndefined()
  const back = seenStep(hidden, true, NOW + 1000 + AWAY_MS)
  expect(back.recapSince).toBe(NOW + 1000)
  expect(seenStep(back, true, NOW + 99_000)).toBe(back)

  const agents = [
    agent({ id: 'd', status: 'completed', endedAt: NOW + 2000 }),
    agent({ id: 'f', status: 'failed', endedAt: NOW + 3000 }),
    agent({ id: 'old', status: 'completed', endedAt: NOW - 5000 }),
    agent({ id: 'n', startTime: NOW + 4000 }),
  ]
  const recap = recapOf(agents, NOW, a => healthOf(a, [], NOW + 10_000))
  expect(recap.done.map(a => a.id).join()).toBe('d')
  expect(recap.failed.map(a => a.id).join()).toBe('f')
  expect(recap.started).toBe(1)
  expect(isRecapEmpty(recapOf([agents[2] as AgentView], NOW, () => 'done'))).toBe(true)
})

test('timeline: bars on one clock, as SVG and as text', async () => {
  const items = [
    { agent: agent({ id: 'p', description: 'plan <it>', startTime: NOW - 100_000 }), depth: 0 },
    { agent: agent({ id: 'c', description: 'child', startTime: NOW - 50_000, status: 'completed', endedAt: NOW - 25_000 }), depth: 1 },
  ]
  const bars = barsOf(items, { p: [step({ startedAt: NOW - 40_000, outcome: 'error' })] }, NOW, () => '#9CA99A', a => healthOf(a, [], NOW))
  expect(bars.map(b => `${b.id}:${b.isLive}:${b.ticks.length}`).join()).toBe('p:true:1,c:false:0')
  const svg = timelineSvg(bars, NOW - 100_000, NOW, 300)
  expect(svg).toContain('plan &lt;it&gt;')
  expect(svg).toContain('now 1:40')
  expect(timelineText(bars[1] as (typeof bars)[number], NOW - 100_000, NOW, 8)).toBe('    ━━  ')
  expect(timelineText(bars[0] as (typeof bars)[number], NOW - 100_000, NOW, 4)).toBe('━━━╸')
})

test('the pane shows changed files, a timeline and the burn rate', async ($, on) => {
  const clock = { t: NOW }
  const listing = { agents: [{ ...live, usage: [{ ...live.usage?.[0], cache_read_input_tokens: 0 }] } as AgentInfo] }
  engine(on, clock, listing.agents)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Edit', file_path: '/repo/src/auth.ts', old_string: 'a', new_string: 'a\nb\nc', agentId: 'a1' } as unknown as Parameters<typeof $.tool.call>[0])
  listing.agents[0] = { ...listing.agents[0], usage: [{ ...live.usage?.[0], cache_read_input_tokens: 30_000 }] } as AgentInfo
  clock.t = NOW + 30_000
  await $.command.run({ command: 'subagents', args: '' } as unknown as Parameters<typeof $.command.run>[0])

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...paneAt(90), surface })
    expect((await ui.find({ type: 'Text', text: /^CHANGED FILES/ }))?.text).toBe('CHANGED FILES 1 · +3 −1')
    expect((await ui.find({ type: 'Text', text: /src\/auth\.ts/ }))?.text).toContain('+3 −1    src/auth.ts')
    expect((await ui.find({ type: 'Text', text: /tok\/min/ }))?.text).toContain('60k tok/min')
    expect((await ui.find({ type: 'Text', text: /^TIMELINE/ }))?.text).toBe('TIMELINE 1:12')
    if (surface === 'terminal') {
      expect((await ui.find({ type: 'Text', text: /━/ }))?.text).toMatch(/^find auth code ━+╸$/)
      expect((await ui.find({ type: 'Text', text: /^✻$/ }))?.text).toBe('✻')
    }
    await ui.unmount()
  }
})

test('faces: one per state, blinking now and then', async () => {
  expect(faceText('ok', 0)).toBe('(•‿•)')
  expect(faceText('ok', 4)).toBe('(-‿-)')
  expect(faceText('failed', 4)).toBe('(×_×)')
  // one Fluent face per state, the same on every redraw so its motion is not restarted
  expect(faceSvg('done')).not.toBe(faceSvg('failed'))
  expect(faceSvg('ok')).toBe(faceSvg('ok'))
})

test('replay: calls in order, and who was at work at that moment', async () => {
  const steps = {
    main: [step({ id: 'm', startedAt: NOW - 50_000, endedAt: NOW - 49_000 })],
    a: [step({ id: 'a1', startedAt: NOW - 90_000 }), step({ id: 'a2', detail: 'reading b.ts', startedAt: NOW - 30_000 })],
    b: [step({ id: 'b1', startedAt: NOW - 40_000 })],
  }
  expect(eventsOf(steps, ['main', 'a', 'b'], NOW - 100_000).map(e => e.step.id).join()).toBe('a1,m,b1,a2')
  const agents = [agent({ id: 'a', startTime: NOW - 95_000 }), agent({ id: 'b', startTime: NOW - 45_000, status: 'completed', endedAt: NOW - 35_000 })]
  expect(momentOf(agents, steps, NOW - 40_000).map(m => `${m.agent.id}:${m.step?.id}`).join()).toBe('a:a1,b:b1')
  expect(momentOf(agents, steps, NOW - 20_000).map(m => `${m.agent.id}:${m.step?.id}`).join()).toBe('a:a2')
})

test('the pane: faces on, and a replay that steps through the run', async ($, on) => {
  const clock = { t: NOW }
  engine(on, clock)
  on('store.set', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: '/repo/src/a.ts', agentId: 'a1' })
  clock.t = NOW + 3000
  await $.tool.call({ tool: 'Read', file_path: '/repo/src/b.ts', agentId: 'a1' })

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...paneAt(90), surface })
    if (surface === 'desktop') {
      await ui.press({ key: 'settings' })
      await ui.press({ key: 'look-faces' })
      await ui.press({ key: 'settings-done' })
      expect((await ui.findAll({ type: 'Svg' })).map(i => String(i.props.alt))).toContain('working face')
      await ui.press({ key: 'toggle-replay' })
    } else {
      expect((await ui.find({ type: 'Text', text: /^\(.‿.\)$/ }))?.text).toMatch(/‿/)
    }
    expect((await ui.find({ type: 'Text', text: /^REPLAY/ }))?.text).toContain('2/2')
    expect((await ui.find({ type: 'Text', text: /cat src\/b\.ts/ }))?.text).toContain('find auth code')
    await ui.press({ key: 'replay-back' })
    expect((await ui.find({ type: 'Text', text: /^REPLAY/ }))?.text).toContain('1/2')
    expect((await ui.find({ type: 'Text', text: /cat src\/a\.ts/ }))?.text).toContain('find auth code')
    await ui.press({ key: 'replay-end' })
    await ui.unmount()
  }
})

test('skills: from tool calls and the agent conversation, once each', async () => {
  const steps = [step({ tool: 'Skill', detail: 'skill pdf' }), step({ tool: 'Read' })]
  const logs = [{ kind: 'tool', text: 'skill pdf' }, { kind: 'tool', text: 'skill xlsx' }, { kind: 'say', text: 'skill nope' }]
  expect(skillsOf(steps, logs).join()).toBe('pdf,xlsx')
  expect(skillsOf(undefined, undefined)).toHaveLength(0)
})

test('past runs: one line of numbers per finished run', async () => {
  const agents = [agent({ id: 'a', type: 'Explore', usd: 0.3, totalTokens: 9000, description: 'read the secret plan' }), agent({ id: 'b', usd: 0.1, status: 'failed', description: 'small' })]
  const r = summaryOf(agents, a => healthOf(a, [], NOW), NOW - 60_000, NOW)
  // the costliest agent's type is kept, never its task text
  expect(r).toEqual({ startedAt: NOW - 60_000, endedAt: NOW, agents: 2, failed: 1, tokens: 14_000, usd: 0.4, top: 'Explore' })
  expect(JSON.stringify(r)).not.toContain('secret plan')
  expect(agentTypeOf('general-purpose')).toBe('general-purpose')
  expect(agentTypeOf('Review the scroll frame')).toBe('')
  expect([ago(10_000), ago(5 * 60_000), ago(3 * 3_600_000), ago(2 * 86_400_000)].join()).toBe('now,5m,3h,2d')
})

test('the pane: a run that ends goes to Past runs and to the store; skills show on the row', async ($, on) => {
  const clock = { t: NOW }
  const stored: Record<string, unknown> = {}
  const listing = { agents: [live] }
  engine(on, clock, listing.agents)
  on('store.set', (_, args) => {
    stored[args.key] = args.value

    return { value: undefined }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Skill', skill: 'pdf', agentId: 'a1' } as unknown as Parameters<typeof $.tool.call>[0])

  let ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^skills:/ }))?.text).toBe('skills: pdf')
  await ui.unmount()

  listing.agents[0] = { ...live, status: 'completed' }
  clock.t = NOW + 60_000
  await $.command.run({ command: 'subagents', args: '' } as unknown as Parameters<typeof $.command.run>[0])
  expect(JSON.stringify(stored.runs)).toContain('"agents":1')

  ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  await ui.press({ key: 'toggle-past' })
  expect((await ui.find({ type: 'Text', text: /agent · / }))?.text).toContain('1 agent · ')
  await ui.unmount()
})

test('past runs saved by an older version lose their task text when the mod starts', async ($, on) => {
  const old = [{ startedAt: 1, endedAt: 2, agents: 1, failed: 0, tokens: 10, usd: 0.1, top: 'read the secret plan' }, { startedAt: 3, endedAt: 4, agents: 1, failed: 0, tokens: 10, usd: 0.1, top: 'Explore' }]
  storedRuns = old
  engine(on, { t: NOW }, [])
  let saved: unknown
  on('store.set', (_, args) => {
    if (args.key === 'runs') saved = args.value

    return { value: undefined }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(JSON.stringify(saved)).not.toContain('secret plan')
  expect((saved as { top: string }[]).map(r => r.top)).toEqual(['', 'Explore'])
  storedRuns = undefined
})

test('watch only: a tool call runs once and its result comes back unchanged, even when the clock fails', async ($, on) => {
  let runs = 0
  on('clock.now', () => {
    throw new Error('clock down')
  })
  on('tool.call', () => {
    runs += 1

    return { result: { output: 'exact' } }
  })
  const ran = await $.tool.call({ tool: 'Read', file_path: '/repo/a.ts', agentId: 'a1' })
  expect(runs).toBe(1)
  expect(JSON.stringify(ran)).toContain('exact')
})

test('the /subagents reply is for the person alone, never a model request', async ($, on) => {
  engine(on, { t: NOW })
  on('store.set', () => ({ value: undefined }))
  for (const args of ['', 'faces on']) {
    const out = await $.command.run({ command: 'subagents', args } as unknown as Parameters<typeof $.command.run>[0])
    expect((out as { isTextDisplayOnly?: boolean }).isTextDisplayOnly).toBe(true)
  }
})

test('settings: turn parts off and on, set the cost alerts; kept in the store', async ($, on) => {
  const stored: Record<string, unknown> = {}
  engine(on, { t: NOW })
  on('store.set', (_, args) => {
    stored[args.key] = args.value

    return { value: undefined }
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: '/repo/a.ts', agentId: 'a1' })

  const ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^TIMELINE/ }))?.text).toContain('TIMELINE')
  await ui.press({ key: 'settings' })
  expect((await ui.find({ type: 'Text', text: /^Settings$/ }))?.text).toBe('Settings')
  await ui.press({ key: 'toggle-timeline' })
  await ui.press({ key: 'toggle-hints' })
  await ui.press({ key: 'toggle-tools' })
  await ui.press({ key: 'agentBudgetUsd-up' })
  await ui.press({ key: 'runBudgetUsd-down' })
  expect(JSON.stringify((stored.prefs as { off: string[] }).off)).toBe('["timeline","hints","tools"]')
  expect((stored.prefs as { agentBudgetUsd: number }).agentBudgetUsd).toBe(1.5)
  await ui.press({ key: 'settings-done' })
  expect(await ui.find({ type: 'Text', text: /^TIMELINE/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^TOOLS$/ })).toBeUndefined()
  expect((await ui.findAll({ type: 'Svg' })).filter(i => String(i.props.alt).startsWith('about:'))).toHaveLength(0)
  expect((await ui.find({ type: 'Text', text: /^Cost alerts/ }))?.text).toContain('~$1.50 or a run passes ~$4.50')
  await ui.unmount()

  const band = await $.ui.mount(BAND)
  expect((await band.find({ type: 'Text', text: /subagent/ }))?.text).toBe('1 subagent')
  await band.unmount()
})

test('why a call failed: hover the ✕ badge on desktop, press it on the terminal', async ($, on) => {
  const clock = { t: NOW }
  const listing = { agents: [live] }
  engine(on, clock, listing.agents, [], e =>
    (e as { command?: string }).command === 'npm test'
      ? { deny: 'Exit code 1: 2 tests failed in auth.spec.ts' }
      : { result: {} },
  )
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'npm test', agentId: 'a1' })
  await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a1' })
  listing.agents[0] = { ...live, status: 'failed' }
  clock.t = NOW + 5000
  await $.command.run({ command: 'subagents', args: '' } as unknown as Parameters<typeof $.command.run>[0])

  const desk = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  const svgs = await desk.findAll({ type: 'Svg' })
  const badge = svgs.find(i => String(i.props.alt).startsWith('1 failed'))
  expect(String(badge?.props.source)).toContain('find auth code: $ npm test → denied: Exit code 1: 2 tests failed in auth.spec.ts')
  expect(badge?.props.isInteractive).toBe(true)
  // the failed agent's own icon says why, and so does its timeline bar
  expect(svgs.map(i => String(i.props.alt)).join('|')).toContain('Failed: the agent ended with an error. Last failed call: $ npm test → denied: Exit code 1')
  expect(String(svgs.find(i => i.props.alt === 'run timeline')?.props.source)).toContain('1 failed:')
  await desk.unmount()

  const term = await $.ui.mount({ ...paneAt(90), surface: 'terminal' })
  await term.press({ key: 'fails-Shell' })
  expect((await term.find({ type: 'Text', text: /^✕ find auth code/ }))?.text).toBe('✕ find auth code: $ npm test → denied: Exit code 1: 2 tests failed in auth.spec.ts')
  await term.press({ key: 'toggle-details' })
  expect((await term.find({ type: 'Text', text: /^⊘ find auth c…/ }))?.text).toContain('$ npm test → denied: Exit code 1')
  await term.unmount()
})

test('the outcome and its reason come from what the tool answered', async () => {
  expect(outcomeOf({ isError: true, text: '  Exit code 1:\n  tests failed ' })).toEqual({ outcome: 'error', error: 'Exit code 1: tests failed' })
  expect(outcomeOf({ isError: true })).toEqual({ outcome: 'error', error: 'error' })
  expect(outcomeOf({ deny: 'rule: no rm' })).toEqual({ outcome: 'denied', error: 'denied: rule: no rm' })
  expect(outcomeOf({ result: {}, text: 'fine' })).toEqual({ outcome: 'ok' })
  expect(outcomeOf({ isError: true, text: 'x'.repeat(400) }).error).toHaveLength(300)
})

test('hover text sits on a shape inside the drawing, never on the drawing itself', async () => {
  for (const svg of [iconSvg('failed', 'why'), infoSvg('why'), badgeSvg('2 ✕', '#F87171', 'why'), faceSvg('failed', 'why'), animalSvg('fox', 'failed', '#F87171', 'why')]) {
    expect(svg).not.toMatch(/<svg[^>]*><title>/)
    expect(svg).toMatch(/<g><title>why<\/title><rect [^>]*fill-opacity="0"/)
  }
})

test("dividers sit under the fixed header and between the sections of the pane and of Settings", async ($, on) => {
  engine(on, { t: NOW })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: '/repo/a.ts', agentId: 'a1' })
  const ui = await $.ui.mount({ ...paneAt(60), surface: 'terminal' })
  // under the header (none again above WORKING, the first section), TIMELINE, TOOLS, and the buttons at the foot
  expect(await ui.findAll({ type: 'Text', text: /^─{20,}$/ })).toHaveLength(4)
  await ui.press({ key: 'settings' })
  expect(await ui.findAll({ type: 'Text', text: /^─{20,}$/ })).toHaveLength(5)
  await ui.unmount()
})

test('faces and animals move, and stop when less motion is asked', async () => {
  const face = faceSvg('ok', 'Working')
  expect(face).toContain('sw-bob')
  expect(face).toContain('prefers-reduced-motion')
  expect(faceSvg('failed')).not.toContain('class="sw-a sw-bob"')
  const fox = animalSvg('fox', 'needs-you', '#E5A795', 'Needs you')
  expect(fox).toContain('sw-wig')
  expect(fox).toContain('fill="#E5A795"')
  expect(fox.indexOf('<title>')).toBeGreaterThan(fox.indexOf('<g>'))
  expect(animalOf('agent-1')).toBe(animalOf('agent-1'))
  expect(animalText('bear', 'failed', 0)).toBe('ʕ×ᴥ×ʔ')
})

test('animals: a random draw per run, no repeats until all are dealt', async () => {
  const ids = ANIMALS.map((_, i) => `a${i}`)
  const one = animalsFor(ids, 1)
  expect(new Set(Object.values(one)).size).toBe(ANIMALS.length)
  expect(animalsFor(ids, 1)).toEqual(one)
  expect(Object.values(animalsFor(ids, 2)).join()).not.toBe(Object.values(one).join())
  expect(ANIMALS.length).toBeGreaterThanOrEqual(20)
})

test('the pane: animals look, chosen in Settings', async ($, on) => {
  const clock = { t: NOW }
  engine(on, clock)
  on('store.set', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: '/repo/src/a.ts', agentId: 'a1' })
  const ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  await ui.press({ key: 'settings' })
  await ui.press({ key: 'look-animals' })
  await ui.press({ key: 'settings-done' })
  expect((await ui.findAll({ type: 'Svg' })).map(i => String(i.props.alt)).some(alt => ANIMALS.some(n => alt === `working ${n}`))).toBe(true)
  await ui.unmount()
})

test('the pane: the header stays put and only what is under it scrolls', async ($, on) => {
  const clock = { t: NOW }
  engine(on, clock)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (let i = 0; i < 6; i++) await $.tool.call({ tool: 'Read', file_path: `/repo/src/${i}.ts`, agentId: 'a1' })
  const base = paneAt(60)
  const ui = await $.ui.mount({ ...base, props: { ...base.props, scroll: { offset: 0, bodyRows: 12 } }, surface: 'desktop' })
  const top = await ui.find({ type: 'Box', key: 'main-top' })
  expect(top).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'settings' })).toBeDefined()
  expect((await ui.find({ type: 'Box', key: 'main-scrolled' }))?.props.marginTop).toBe(-0)
  expect((await ui.find({ type: 'Box', key: 'main-window' }))?.props.overflow).toBe('hidden')
  // the wheel's moves, kept between the top and the end
  expect(nextOffset(0, 3, 20)).toBe(3)
  expect(nextOffset(3, -10, 20)).toBe(0)
  expect(nextOffset(3, 10_000, 20)).toBe(20)
  expect(nextOffset(50, 1, 20)).toBe(20)
  // the header is still the same one, outside the window
  expect((await ui.find({ type: 'Box', key: 'main-top' }))?.props.flexShrink).toBe(0)
  await ui.unmount()
})

test('rows of a drawn tree, roughly', async () => {
  const text = (t: string, props = {}) => ({ type: 'Text', props: { ...props, children: t } })
  const col = (children: unknown[], props = {}) => ({ type: 'Box', props: { flexDirection: 'column', ...props, children } })
  expect(estimateRows(col([text('a'), text('b')], { gap: 1 }), 40)).toBe(3)
  expect(estimateRows(text('x'.repeat(90)), 40)).toBe(3)
  expect(estimateRows(text('x'.repeat(90), { wrap: 'truncate-end' }), 40)).toBe(1)
  expect(estimateRows({ type: 'Box', props: { flexDirection: 'row', children: [text('a'), col([text('b'), text('c')])] } }, 40)).toBe(2)
  expect(estimateRows(col([text('a'), { type: 'Box', props: { display: 'none', children: [text('b')] } }]), 40)).toBe(1)
})

test('changed files: only edits that went through, never an empty row', async ($, on) => {
  // an old entry with no counted lines is left out
  expect(changedFiles({ main: [{ path: '/x/old.ts', isWrite: true }, { path: '/x/new.ts', isWrite: true, added: 2, removed: 0 }] }).map(f => f.path)).toEqual(['/x/new.ts'])

  engine(on, { t: NOW }, [], [], e => (String((e as { file_path?: string }).file_path).includes('refused') ? { deny: 'no' } : { result: {} }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Edit', file_path: '/repo/refused.ts', old_string: 'a', new_string: 'b\nc', agentId: 'a1' })
  await $.tool.call({ tool: 'Edit', file_path: '/repo/fine.ts', old_string: 'a', new_string: 'b\nc', agentId: 'a1' })
  const ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  const rows = (await ui.findAll({ type: 'Text', text: /\.ts/ })).map(t => t.text).join('\n')
  expect(rows).toContain('fine.ts')
  expect(rows).not.toContain('refused.ts')
  expect((await ui.find({ type: 'Text', text: /shell commands are not counted/ }))?.text).toBeDefined()
  await ui.unmount()
})

test('simple view is the default: only the agents, as animals; the rest is off', async ($, on) => {
  storedPrefs = undefined
  const toasts: string[] = []
  engine(on, { t: NOW }, [live], toasts)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: '/repo/a.ts', agentId: 'a1' })
  const ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  const alts = (await ui.findAll({ type: 'Svg' })).map(i => String(i.props.alt))
  expect(alts.some(alt => ANIMALS.some(n => alt === `working ${n}`))).toBe(true)
  expect(alts.some(alt => alt.startsWith('about:') || alt === 'run timeline')).toBe(false)
  expect(await ui.find({ type: 'Text', text: /^CHANGED FILES|^TOOLS|^WORKING/ })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'settings' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'toggle-details' })).toBeUndefined()
  // the band says nothing in simple view
  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Text', text: /find auth code/ })).toBeUndefined()
  await band.unmount()
  // Settings: the switch, and the full choices only once it is off
  await ui.press({ key: 'settings' })
  expect(await ui.find({ type: 'Button', key: 'toggle-timeline' })).toBeUndefined()
  await ui.press({ key: 'toggle-simple' })
  expect(await ui.find({ type: 'Button', key: 'toggle-timeline' })).toBeDefined()
  await ui.press({ key: 'settings-done' })
  expect(await ui.find({ type: 'Text', text: /^WORKING/ })).toBeDefined()
  await ui.unmount()
  storedPrefs = { isSimple: false }
})

// ── Red team: hostile text from agents, tools and files ─────────────────────

test('red team: escape codes, control characters and direction marks never reach the screen', async () => {
  expect(clean('\x1b[2J\x1b[31mred\x1b[0m')).toBe('red')
  expect(clean('\x1b]8;;https://evil.example\x07click\x1b]8;;\x07')).toBe('click')
  expect(clean('\x1b]0;new title\x07ok')).toBe('ok')
  expect(clean('a\x00b\x07c\x7fd\x9be')).toBe('abcde')
  // "Trojan Source": a right-to-left override makes evil.exe read as exe.txt
  expect(clean('invoice\u202Etxt.exe')).toBe('invoicetxt.exe')
  expect(clean('a\u2066b\u2069c\u200Fd')).toBe('abcd')
  expect(clean('x\uD800y')).toBe('xy')
  expect(describeCall('Bash', { command: 'echo \x1b[2J\x1b[Hgone' })).toBe('$ echo gone')
})

test('red team: keys, tokens and passwords are hidden wherever text is shown', async () => {
  const cases: [string, string][] = [
    ['curl -H "Authorization: Bearer abcdef1234567890xyz" https://api.x.io', 'Bearer •••'],
    ['export OPENAI_API_KEY=sk-proj-' + 'abcdefghijklmnop1234', 'OPENAI_API_KEY=•••'],
    ['ANTHROPIC_API_KEY="sk-ant-' + 'api03-abcdefghijklmnopqrstu" claude', 'ANTHROPIC_API_KEY=•••'],
    ['git clone https://user:hunter2pass@github.com/o/r', '://•••@'],
    ['echo ghp_' + 'abcdefghijklmnopqrstuvwxyz0123 | gh auth login', 'ghp_•••'],
    ['mysql -u root --password=hunter2 db', '--password=•••'],
    ['aws s3 ls # AKIA' + 'ABCDEFGHIJKLMNOP', 'AKIA•••'],
    ['stripe sk_live_' + 'abcdefgh12345678', 'sk_live_•••'],
    ['slack xoxb-' + '1234-5678-abcdefgh', 'xoxb-•••'],
    ['echo eyJ' + 'hbGciOiJIUzI1.eyJzdWIiOiIxMjM0.SflKxwRJSMeKKF2QT4', 'jwt •••'],
    ['-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIB\n-----END RSA PRIVATE KEY-----', '[private key •••]'],
    ['DB_PASSWORD: s3cr3t!', 'DB_PASSWORD: •••'],
  ]
  for (const [raw, shown] of cases) {
    const out = redact(raw)
    expect(out).toContain(shown)
    for (const secret of ['abcdef1234567890xyz', 'abcdefghijklmnop1234', 'hunter2', 'abcdefghijklmnopqrstuvwxyz0123', 'ABCDEFGHIJKLMNOP', 's3cr3t', 'MIIEpAIB', 'SflKxwRJSMeKKF2QT4']) {
      expect(out.includes(secret)).toBe(false)
    }
  }
  // ordinary text is left alone
  expect(redact('reading src/auth/token-store.ts')).toBe('reading src/auth/token-store.ts')
  expect(redact('npm run build && git push')).toBe('npm run build && git push')
  // and the paths through the mod: the step line, a failed call's reason
  expect(describeCall('Bash', { command: 'curl -H "Authorization: Bearer abcdef1234567890xyz" x' })).not.toContain('abcdef1234567890xyz')
  expect(outcomeOf({ isError: true, text: 'auth failed for token=abcd1234efgh5678' }).error).toBe('auth failed for token=•••')
  expect(safeText('\x1b[31mAPI_KEY=zzz123\x1b[0m')).toBe('API_KEY=•••')
})

test('red team: hostile text cannot break or inject into a drawing', async () => {
  const evil = '</title><script>alert(1)</script><a href="javascript:x">"\'\x00\x1b[2J'
  for (const svg of [iconSvg('failed', evil), infoSvg(evil), badgeSvg(evil, '#F87171', evil), faceSvg('failed', evil), animalSvg('fox', 'ok', '#fff', evil)]) {
    expect(svg).not.toContain('<script')
    expect(svg).not.toContain('\x00')
    expect(svg.match(/<title>/g)?.length ?? 0).toBe(1)
    expect(svg.match(/<\/title>/g)?.length ?? 0).toBe(1)
  }
  const bars = barsOf(treeOf([{ ...live, id: 'x', description: evil, totalTokens: 0, lastActiveAt: NOW } as AgentView]), {}, NOW, () => '#fff', () => 'ok')
  const svg = timelineSvg(bars, NOW - 60_000, NOW, 300)
  expect(svg).not.toContain('<script')
})

test('red team: a hostile agent cannot break the pane or the band, and secrets stay hidden there', async ($, on) => {
  const evil: AgentInfo = {
    ...live,
    id: 'evil',
    description: '\x1b[2J\u202Egnp.exe</title><script>x</script> API_KEY=supersecret123 ' + 'A'.repeat(50_000),
    label: '\x1b]0;pwned\x07label',
  }
  engine(on, { t: NOW }, [evil])
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'curl -H "Authorization: Bearer abcdef1234567890xyz" \x1b[2J https://x.io', agentId: 'evil' })
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...paneAt(90), surface })
    const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text).join('\n')
    const svgs = (await ui.findAll({ type: 'Svg' })).map(i => String(i.props.source)).join('\n')
    // plain text is drawn as text, never as markup: a literal "<script>" there is harmless; in a drawing it must be escaped
    if (svgs.includes('<script')) throw new Error(`${surface}: markup got into a drawing`)
    for (const bad of ['\x1b', '\u202E', 'supersecret123', 'abcdef1234567890xyz']) {
      if (texts.includes(bad) || svgs.includes(bad)) throw new Error(`${surface}: ${JSON.stringify(bad)} in ${texts.includes(bad) ? 'text' : 'drawing'}: ${JSON.stringify((texts.includes(bad) ? texts : svgs).split('\n').find(l => l.includes(bad))?.slice(0, 200))}`)
    }
    await ui.unmount()
  }
  const band = await $.ui.mount(BAND)
  const bandText = (await band.findAll({ type: 'Text' })).map(t => t.text).join('\n')
  for (const bad of ['\x1b', '\u202E', 'supersecret123', 'abcdef1234567890xyz']) {
    if (bandText.includes(bad)) throw new Error(`band: ${JSON.stringify(bad)}: ${JSON.stringify(bandText.split('\n').find(l => l.includes(bad))?.slice(0, 200))}`)
  }
  await band.unmount()
})


// ── Performance ──────────────────────────────────────────────────────────────

test('tool-call notes: applied in order, a step added twice counts once, at most 30 kept', async () => {
  const empty = { steps: {}, counts: {}, touched: {} }
  const add = (id: string) => ({ kind: 'add' as const, loop: 'a', step: step({ id }) })
  const once = applyOps(empty, [add('1'), { kind: 'end', loop: 'a', id: '1', patch: { outcome: 'ok' } }, { kind: 'touch', loop: 'a', touch: { path: '/x.ts', isWrite: true }, change: { added: 2, removed: 1 } }])
  expect(once.steps.a?.[0]?.outcome).toBe('ok')
  expect(once.counts.a).toBe(1)
  expect(once.touched.a?.[0]).toEqual({ path: '/x.ts', isWrite: true, added: 2, removed: 1 })
  expect(applyOps(once, [add('1')]).counts.a).toBe(1)
  const many = applyOps(empty, Array.from({ length: 40 }, (_, i) => add(String(i))))
  expect(many.steps.a).toHaveLength(30)
  expect(many.counts.a).toBe(40)
  expect(applyOps(once, [])).toBe(once)
})

test('a big run stays quick: calls cost the same at 300 agents, and the pane draws a capped number of rows', async ($, on) => {
  const agents: AgentInfo[] = Array.from({ length: 300 }, (_, i) => ({ ...live, id: `p${i}`, description: `agent ${i}`, startTime: NOW - 60_000 + i }))
  engine(on, { t: NOW }, agents)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const time = async (from: number, to: number) => {
    const t = Date.now()
    for (let i = from; i < to; i++) await $.tool.call({ tool: 'Read', file_path: `/repo/${i}.ts`, agentId: `p${i}` })

    return (Date.now() - t) / (to - from)
  }
  const early = await time(0, 50)
  await time(50, 250)
  const late = await time(250, 300)
  // per call it does not grow with the agents already seen (allow for noise)
  expect(late).toBeLessThan(Math.max(3, early * 3))
  const ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^\+\d+ more$/ }))?.text).toBe('+275 more')
  await ui.unmount()
})

test('a big run in Simple view: at most 60 animals drawn, the rest counted', async ($, on) => {
  storedPrefs = { isSimple: true }
  const agents: AgentInfo[] = Array.from({ length: 300 }, (_, i) => ({ ...live, id: `p${i}`, description: `agent ${i}`, startTime: NOW - 60_000 + i }))
  engine(on, { t: NOW }, agents)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...paneAt(90), surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^\+\d+ more agents$/ }))?.text).toBe('+240 more agents')
  expect(await ui.findAll({ type: 'Svg' })).toHaveLength(60)
  await ui.unmount()
  storedPrefs = { isSimple: false }
})
