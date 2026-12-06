// Tool calls come fast and from many agents at once. Writing the whole map of
// steps, counts and files on every call costs more the more agents there are,
// and redraws the pane each time. So each call adds a small note here, the
// notes are written in one batch a few times a second, and whoever reads the
// maps sees them with the notes not yet written applied: always exact, cheap
// for the call. Pure, no `$`.
import type { Step, Touch } from '../types'
import { mergeTouch } from './watching'

export type Op =
  | { kind: 'add'; loop: string; step: Step }
  | { kind: 'end'; loop: string; id: string; patch: Partial<Step> }
  | { kind: 'touch'; loop: string; touch: Touch; change?: { added: number; removed: number } }

export type Hot = { steps: Record<string, Step[]>; counts: Record<string, number>; touched: Record<string, Touch[]> }

/** Steps kept per agent. */
export const STEPS_KEPT = 30

/**
 * The maps with the notes applied, oldest first. Only the agents a note names
 * are copied. Adding a step already there does nothing, so applying a note
 * twice (a reader between a batch's write and its clearing) changes nothing.
 */
export const applyOps = (hot: Hot, ops: readonly Op[]): Hot => {
  if (ops.length === 0) return hot
  const steps = { ...hot.steps }
  const counts = { ...hot.counts }
  const touched = { ...hot.touched }
  const copied = new Set<string>()
  const own = (loop: string): Step[] => {
    if (!copied.has(loop)) {
      steps[loop] = [...(steps[loop] ?? [])]
      copied.add(loop)
    }

    return steps[loop] ?? []
  }
  for (const op of ops) {
    if (op.kind === 'add') {
      const list = own(op.loop)
      if (list.some(s => s.id === op.step.id)) continue
      list.push(op.step)
      if (list.length > STEPS_KEPT) list.splice(0, list.length - STEPS_KEPT)
      counts[op.loop] = (counts[op.loop] ?? 0) + 1
    } else if (op.kind === 'end') {
      const list = own(op.loop)
      const i = list.findIndex(s => s.id === op.id)
      const found = list[i]
      if (found) list[i] = { ...found, ...op.patch }
    } else {
      touched[op.loop] = mergeTouch(touched[op.loop] ?? [], op.touch, op.change)
    }
  }

  return { steps, counts, touched }
}
