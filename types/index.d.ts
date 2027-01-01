export type Checkpoint = {
  title: string
  status: 'pending' | 'in_progress' | 'done'
  // What came of it, in the model's words.
  note?: string
  // When it started and ended, on the clock of the work done.
  from?: number
  to?: number
  // Ended beside another step, and never said to be started: its time is not known.
  isShared?: true
}

export type Plan = {
  title: string
  // When it started, on the clock of the work done.
  from: number
  steps: Checkpoint[]
}

// The clock of the work done: milliseconds spent working up to `since`, or up to
// now when the session is not working.
export type Work = { total: number; since?: number }

// What the session has been doing, oldest first, each for the step of that title.
export type Line = { step: string; text: string }
export type Activity = { lines: Line[]; isFailed?: boolean }

// A subagent the session started, with the step it works for: while it runs, one of
// those under way, or none ('') when none is. What it has been doing is oldest first.
export type Agent = {
  id: string
  title: string
  step: string
  status: 'running' | 'done' | 'failed'
  lines: string[]
}

// A command or a watch left to run by itself. Without a text the session gave none.
export type Job = { id: string; text: string }

// Whom or what the session says it waits for ('' for nothing), and what it needs.
export type Wait = { who: '' | 'user' | 'session' | 'other'; what: string }

// What the engine last said of the session. Of one at rest, also what may set it going
// again: the time of a wake-up it has booked ('' when it is not one of today), and the
// session it wrote to in its last turn.
export type Rest = {
  status: 'busy' | 'waiting' | 'idle'
  isPermission?: boolean
  wakes?: string
  wroteTo?: string
}

// What /goal asked the session to reach: as it was written, and in a few words
// once the small model has said them. A goal may also end without being met: by a rule of its
// own, such as "or stop after 20 turns", or because it cannot be.
export type Goal = {
  condition: string
  words: string
  status: 'active' | 'met' | 'stopped' | 'failed'
}

// The last request to the model of the summaries: the one chosen, the one the engine
// sent it to, and why no answer came, if none did.
export type Asked = { choice: string; model?: string; failure?: string }

declare module 'claude-code' {
  interface PluginState {
    headway: {
      plan: Shaped<Plan>
      work: Shaped<Work>
      activity: Shaped<Activity>
      agents: Shaped<Agent[]>
      jobs: Shaped<Job[]>
      goal: Shaped<Goal>
      wait: Shaped<Wait>
      rest: Shaped<Rest>
      isOpen: boolean | null
      language: string | null
      words: Shaped<Record<string, string>>
      isChoosing: boolean
      isExplained: boolean
      asked: Shaped<Asked>
      minutes: number
    }
  }
}
