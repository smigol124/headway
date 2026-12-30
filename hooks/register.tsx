import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Activity, Agent, Checkpoint, Goal, Language, Line, Plan, Work } from '../types'

const OWN_TOOL = 'mcp__headway__set'
const MAX = 12

// The person's settings: plugin.json declares them, and their defaults.
let settings: {
  summaries: boolean
  model: string
  subagents: boolean
  open: boolean
  language: 'auto' | Language
}

// The tool's description says how it is called; this, when. Without it some models
// left the bar empty (Sonnet 5.6, 2026-12-30).
const RULE = `# Progress bar
The user follows this session on a bar above the prompt, and only you fill it, with ${OWN_TOOL}. Call it before anything else in any work of three or more steps, however easy, such as writing some code, testing it and documenting it; then as soon as each step ends or the plan changes, before going on, and once more when the last one ends. Not for a question or a quick change. Only the main conversation calls it.`

const NO_PLAN: Plan = { title: '', from: 0, steps: [] }
const plan = atom({ plugin: 'headway', key: 'plan' } as const, NO_PLAN, {
  shape: 'plan-1',
})
const work = atom(
  { plugin: 'headway', key: 'work' } as const,
  { total: 0 },
  { shape: 'work-1' },
)
const activity = atom(
  { plugin: 'headway', key: 'activity' } as const,
  { lines: [] },
  { shape: 'activity-2' },
)
const agents = atom(
  { plugin: 'headway', key: 'agents' } as const,
  [] as Agent[],
  { shape: 'agents-1' },
)
const NO_GOAL: Goal = { condition: '', words: '', status: 'active' }
const goal = atom({ plugin: 'headway', key: 'goal' } as const, NO_GOAL, {
  shape: 'goal-1',
})
// Null until its button is pressed: then the setting says.
const isOpen = atom(
  { plugin: 'headway', key: 'isOpen' } as const,
  null as boolean | null,
)
// Counts minutes: the open band reads it, so its times move on by themselves.
const minutes = atom({ plugin: 'headway', key: 'minutes' } as const, 0)

// What the user speaks, as a code; null until the session says it.
// ponytail: a session taken up again has the one last used on the machine, until
// it sets its steps.
const language = atom(
  { plugin: 'headway', key: 'language' } as const,
  null as string | null,
)

// What the band says of its own; the rest is in the words of the session.
const TEXT = {
  en: {
    goal: {
      active: 'Goal:',
      met: 'Goal reached:',
      stopped: 'Goal stopped:',
      failed: 'Goal out of reach:',
    },
    show: 'Show the steps',
    hide: 'Hide the steps',
    steps: 'Steps',
    total: 'Total',
    activity: 'Activity of the step',
    activities: 'Activity of the steps',
    failed: 'Summary failed',
    coming: 'Coming…',
    quiet: 'No recent activity',
    agents: 'Subagents',
    agent: 'Agent',
    more: (count: number) => `+ ${count} more`,
  },
  it: {
    goal: {
      active: 'Obiettivo:',
      met: 'Obiettivo raggiunto:',
      stopped: 'Obiettivo interrotto:',
      failed: 'Obiettivo irraggiungibile:',
    },
    show: 'Mostra i passi',
    hide: 'Nascondi i passi',
    steps: 'Passi',
    total: 'Totale',
    activity: 'Attività del passo',
    activities: 'Attività dei passi',
    failed: 'Riassunto non riuscito',
    coming: 'In arrivo…',
    quiet: 'Nessuna attività recente',
    agents: 'Subagenti',
    agent: 'Agente',
    more: (count: number) => (count === 1 ? '+ 1 altro' : `+ ${count} altri`),
  },
}

const LOOK = {
  done: { color: 'success', mark: '✓' },
  in_progress: { color: 'claude', mark: '◐' },
  pending: { color: 'subtle', mark: '○' },
} as const

const AGENT_LOOK = {
  running: { color: 'claude', mark: '◐' },
  done: { color: 'subtle', mark: '✓' },
  failed: { color: 'subtle', mark: '✕' },
} as const

const GOAL_LOOK = {
  active: { color: 'claude', mark: '◎' },
  met: { color: 'success', mark: '✓' },
  stopped: { color: 'warning', mark: '■' },
  failed: { color: 'error', mark: '✕' },
} as const

// Their `description` says what the call does. Elsewhere, as on a card or an
// event, it is the content itself.
const TELLS = ['Bash', 'PowerShell', 'Agent', 'Monitor']

// Prompts that are not the user moving on.
const NOT_USER = [
  'task-notification',
  'scheduled-trigger',
  'peer',
  'peer-send-message',
  'plugin',
  'projects-relay',
  'channel',
  'coordinator',
  'observer',
  'observer-activity',
  'auto-continuation',
]

// The activity lines are the small model's, asked as the band opens, each time, and then,
// while it is open, so many milliseconds after something is done.
const PAUSE = 15_000
const SAY =
  'in everyday words: no file, command or tool names. Never say that something succeeded or is finished, and do not guess what is not said: of a file only named, say no more than the name tells.'
// Examples in more languages, or none at all for the helpers: with one alone the
// lines came out in its language, whatever the titles' was (measured 2026-12-30).
const ASK = (
  language: string,
) => `You write the activity lines of a progress bar, for a person who does not follow the technical details.
You get the work, the steps under way, each with its letter and the lines already shown for it, and what the session has done since.
Answer with the lines to add and nothing else, as plain text: 1 to 3 in all, oldest first, one for each distinct activity, small actions of one purpose joined in one line.
Each line is the letter of the step it was done for, a colon, and a noun phrase of 3 to 8 words, such as "B: Correzione dei totali per mese", "B: Fixing the monthly totals" or "B: Korrektur der Monatssummen", always in ${language}.
Several lines may have the same letter, and a step may have none. Choose the step by what its title says; when it is not clear, take the last one. Do not explain the choice.
Say what is being done for the step, ${SAY}
If nothing new is being done beyond the lines shown, answer only: =`
const ASK_AGENTS = (
  language: string,
) => `You write the activity lines of a progress bar, for a person who does not follow the technical details.
You get the work and the helpers at work on it, each with its letter, its task, the lines already shown for it and what it has done since.
Answer with the lines to add and nothing else, as plain text: 1 or 2 for each helper, oldest first, small actions of one purpose joined in one line.
Each line is the letter of the helper, a colon, and a noun phrase of 3 to 8 words, in ${language}.
Say what the helper is doing for its task, ${SAY} Leave out a helper that does nothing new beyond its lines.`
const ASK_STEP = `A working session has several steps under way and gives a task to a helper. Answer with the letter of the step the task is for, by what the titles say, and nothing else. When it is not clear, take the last one.`
// The session names its subagents, and at times not in the user's language. That is
// told by its name: left to infer it from the work's title, "Headway 1.1.0" had
// Italian titles put in English (measured 2026-12-30).
const ASK_TITLE = (
  language: string,
) => `You get the title of a task. Do not carry out the task and do not answer it: put its title in ${language}.
Answer with the title and nothing else, as plain text: word for word as it is when it is in ${language} already, else translated in full into ${language}, as short as it was. Leave the names of files, programs and products as they are.`

// A goal longer than this, in characters, is shown in the small model's words.
const SHORT = 60
const ASK_GOAL = `You get the goal a person set for a working session. Do not carry it out and do not answer it: say it in short, for one line of a progress bar.
Answer with 4 to 9 words and nothing else, as plain text, in the language of the goal: what must be reached, not how to work on it. Leave out what is not in the goal.`

// From these widths on, in cells, the open band has two columns, and the second
// has the subagents beside the activity.
const WIDE = 90
const WIDER = 120

const textOf = async ($: EngineInterface) => {
  const code =
    settings.language === 'auto' ? await read($, language) : settings.language

  return TEXT[code?.toLowerCase().startsWith('it') ? 'it' : 'en']
}

const isOpenNow = async ($: EngineInterface) =>
  (await read($, isOpen)) ?? settings.open

// By form alone: what is none makes Intl fail, here and in `spokenIn`.
const isLanguage = (one: unknown): one is string => {
  try {
    return typeof one === 'string' && Intl.getCanonicalLocales(one).length > 0
  } catch {
    return false
  }
}

// For the small model, which takes some codes for something else.
const spokenIn = async ($: EngineInterface) => {
  const code = await read($, language)

  return code === null
    ? undefined
    : new Intl.DisplayNames(['en'], { type: 'language' }).of(code)
}

// A line break would make two rows of one.
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

// An answer that is a title, without quotes around it or marks of code.
const titleOf = (answer: string) =>
  oneLine(answer.replaceAll('`', '')).replace(/^["'*]+|["'*.]+$/g, '')

// What the model sent, or null when it is no list of checkpoints.
const parse = (input: unknown): Checkpoint[] | null => {
  if (!Array.isArray(input) || input.length > MAX) {
    return null
  }

  const isValid = input.every(
    one =>
      typeof one?.title === 'string' &&
      one.title.trim() !== '' &&
      Object.hasOwn(LOOK, one.status) &&
      (one.note === undefined || typeof one.note === 'string'),
  )

  return isValid
    ? input.map(({ title, status, note }) => ({
        title: oneLine(title),
        status,
        ...(note?.trim() && { note: oneLine(note) }),
      }))
    : null
}

const workedAt = (clock: Work, now: number) =>
  clock.total + (clock.since === undefined ? 0 : now - clock.since)

// The steps under way, or else the next one.
const currentsOf = (steps: Checkpoint[]) => {
  const under = steps.filter(one => one.status === 'in_progress')

  return under.length > 0
    ? under
    : steps.filter(one => one.status === 'pending').slice(0, 1)
}

const isIn = (steps: Checkpoint[], title: string) =>
  steps.some(one => one.title === title)

// The new plan, with what is known of the steps that were there already. Each is
// matched once, as two may have one title; a step to do again starts anew.
const merge = (before: Plan, title: string, sent: Checkpoint[], now: number) => {
  const left = [...before.steps]
  const goesOn =
    left.length > 0 &&
    (title === before.title ||
      sent.some(one => left.some(old => old.title === one.title)))
  const from = goesOn ? before.from : now
  // A step that ends without having been said to start had all the time since
  // the last one ended, unless another was under way; of more, the first.
  let free =
    goesOn && !left.some(one => one.status === 'in_progress')
      ? Math.max(from, ...left.map(one => one.to ?? from))
      : undefined

  const steps = sent.map((one): Checkpoint => {
    const at = left.findIndex(old => old.title === one.title)
    const was = at < 0 ? undefined : left.splice(at, 1)[0]

    if (one.status === 'pending') {
      return one
    }
    if (was?.status === one.status) {
      return { ...was, ...one }
    }
    if (one.status === 'in_progress') {
      // Taken up again, it goes on from the time it had.
      const spent = (was?.to ?? 0) - (was?.from ?? was?.to ?? 0)

      return { ...one, from: now - spent }
    }

    const start = was?.from ?? free
    free = undefined

    return {
      ...one,
      to: now,
      ...(start !== undefined && { from: start }),
      ...(start === undefined && goesOn && { isShared: true as const }),
    }
  })

  return { title, from, steps }
}

const inWords = (spent: number) => {
  const whole = Math.floor(Math.max(0, spent) / 60_000)

  if (whole < 1) return '< 1 min'
  if (whole < 60) return `${whole} min`

  return `${Math.floor(whole / 60)} h ${whole % 60} min`
}

// The work a step took, or has taken so far.
const durationOf = (one: Checkpoint, now: number) => {
  if (one.status === 'pending') return ''
  if (one.from === undefined) return one.isShared ? '–' : ''

  return inWords((one.to ?? now) - one.from)
}

// What a call does, for the small model. Never a command, a pattern or an address: they
// may hold a password, and what it writes stays on screen.
const labelOf = (call: { tool: string }) => {
  const input = call as Record<string, unknown>
  const text = (key: string) =>
    typeof input[key] === 'string' ? (input[key] as string) : ''
  const file = (text('file_path') || text('notebook_path'))
    .split(/[\\/]/)
    .at(-1)
  const isMcp = call.tool.startsWith('mcp__')
  const about = TELLS.includes(call.tool) ? text('description') : file

  return oneLine(
    `${call.tool.replace(/^mcp__.+?__/, '')} ${isMcp ? '' : about}`,
  ).slice(0, 160)
}

const letterOf = (at: number) => String.fromCharCode(65 + at)

// The lines in an answer, each as "B: What is done", with the place of its letter
// among those asked about, and without the marks of a list or of code. When only
// one was asked about, any letter is its own; else one about none of them is left
// out. So is one without a letter, the model thinking aloud, unless only one was asked
// about and no line has any.
const linesOf = (answer: string, count: number) => {
  const rows = answer.split('\n').map(one => {
    const [, letter = '', said = one] =
      /^\W*(?:(?:step|helper) )?([A-L])[:)](.*)/i.exec(one) ?? []

    return {
      letter,
      at: count === 1 ? 0 : letter.toUpperCase().charCodeAt(0) - 65,
      text: oneLine(
        said.replace(/^(?:[\s\-*•"'`]|\d+[.)])+|["'`.,]+$/g, ''),
      ).slice(0, 90),
    }
  })
  const hasLetters = rows.some(one => one.letter !== '')

  return rows.filter(
    one =>
      one.at < count &&
      (one.letter !== '' || !hasLetters) &&
      /\p{L}{2}/u.test(one.text),
  )
}

const listOf = (lines: string[]) => lines.slice(-5).join('\n') || '(none)'

// What the session did for the steps under way and no line tells yet; and each
// subagent, the work of its own subagents being its own.
let untold: string[] = []
const untoldOf = new Map<string, string[]>()
const parentOf = new Map<string, string>()
let isDue = false
let isAsking = false

// Left to itself Haiku thinks before some answers, up to 700 tokens for a line of
// ten words; with little effort the lines came out as good (measured 2026-12-29).
// A model the person may not use is refused with an error: no answer either.
const ask = ($: EngineInterface, system: string, prompt: string) =>
  $.model
    .complete({
      model: settings.model,
      effort: 'low',
      system,
      prompt,
      maxTokens: 400,
      timeoutMs: 30_000,
    })
    .catch(() => ({ isAnswered: false as const }))

const tellSteps = async (
  $: EngineInterface,
  work: string,
  under: Checkpoint[],
  lines: Line[],
) => {
  if (untold.length === 0) return

  const about = under.map(
    ({ title }, at) =>
      `Step ${letterOf(at)}: ${title}\nLines already shown for it:\n${listOf(lines.filter(one => one.step === title).map(one => one.text))}\n`,
  )
  const did = untold.map(one => `- ${one}`).join('\n')
  untold = []

  const said = await ask(
    $,
    ASK((await spokenIn($)) ?? "the language of the steps' titles"),
    `Work: ${work}\n${about.join('')}Since then:\n${did}`,
  )
  // An answer may come when a step is over, or all of them.
  const still = currentsOf((await read($, plan)).steps)
  if (!under.some(one => isIn(still, one.title))) return

  const more = said.isAnswered
    ? linesOf(said.text, under.length)
        .slice(0, 3)
        .map(({ at, text }): Line => ({ step: under[at]?.title ?? '', text }))
    : []

  await update($, activity, (now): Activity => ({
    // The last few of each step: a busy one does not push out a quiet one's.
    lines: [...now.lines, ...more].filter(
      (one, at, all) =>
        isIn(still, one.step) &&
        all.slice(at).filter(({ step }) => step === one.step).length <= MAX,
    ),
    isFailed: !said.isAnswered,
  }))
}

const tellAgents = async (
  $: EngineInterface,
  work: string,
  helpers: Agent[],
) => {
  if (helpers.length === 0) return

  const about = helpers.map(({ id, title, lines }, at) => {
    const did = (untoldOf.get(id) ?? []).map(one => `- ${one}`).join('\n')
    untoldOf.delete(id)

    return `Helper ${letterOf(at)}: ${title}\nLines already shown for it:\n${listOf(lines)}\nSince then:\n${did}\n`
  })
  const said = await ask(
    $,
    ASK_AGENTS((await spokenIn($)) ?? "the language of the work's title"),
    `Work: ${work}\n${about.join('')}`,
  )
  if (!said.isAnswered) return

  const more = linesOf(said.text, helpers.length)

  await update($, agents, all =>
    all.map(one => {
      const own = more.filter(({ at }) => helpers[at]?.id === one.id)

      return own.length === 0
        ? one
        : {
            ...one,
            lines: [...one.lines, ...own.map(({ text }) => text)].slice(-MAX),
          }
    }),
  )
}

const tell = async ($: EngineInterface) => {
  if (!settings.summaries) return

  const { title, steps } = await read($, plan)
  const under = currentsOf(steps)
  const { lines } = await read($, activity)
  const helpers = (await read($, agents))
    .filter(one => untoldOf.has(one.id))
    .slice(0, MAX)
  const open = await isOpenNow($)

  // Looked at last: two may have come this far together.
  if (isAsking || under.length === 0 || !open) return
  if (untold.length === 0 && helpers.length === 0) return

  isAsking = true

  try {
    await Promise.all([
      tellSteps($, title, under, lines),
      tellAgents($, title, helpers),
    ])
  } finally {
    isAsking = false
    if (untold.length > 0 || untoldOf.size > 0) tellSoon($)
  }
}

const tellSoon = ($: EngineInterface) => {
  if (isDue) return

  isDue = true
  $.clock.after(PAUSE, () => {
    isDue = false
    tell($).catch(() => {})
  })
}

// Its title in the user's language. Without an answer it stays as it was given, and
// is looked at again with its next step.
const translate = async (
  $: EngineInterface,
  { id, title, isSettled }: Agent,
) => {
  const spoken = await spokenIn($)
  if (isSettled || spoken === undefined) return

  const said = await ask($, ASK_TITLE(spoken), title)
  const words = said.isAnswered ? titleOf(said.text) : ''

  if (words !== '') {
    await update($, agents, all =>
      all.map(one =>
        one.id === id ? { ...one, title: words, isSettled: true } : one,
      ),
    )
  }
}

// The step a subagent works for: the only one under way, or the one the small model picks by
// the titles. Until it answers, or if it does not, the last one.
const place = async ($: EngineInterface, agent: Agent) => {
  const { id, title } = agent
  const under = currentsOf((await read($, plan)).steps)
  const last = under.at(-1)?.title ?? ''
  const put = (step: string, isStill = (_: Agent) => true) =>
    update($, agents, all =>
      all.map(one => (one.id === id && isStill(one) ? { ...one, step } : one)),
    )
  await put(last)

  if (last === '' || !settings.summaries || !settings.subagents) return
  // Not before there are steps: they come with the language.
  translate($, agent).catch(() => {})
  if (under.length < 2) return

  const said = await ask(
    $,
    ASK_STEP,
    `${under.map((one, at) => `Step ${letterOf(at)}: ${one.title}`).join('\n')}\nTask: ${title}`,
  )
  const letter = said.isAnswered
    ? /^\W*(?:step )?([A-L])\b/i.exec(said.text)?.[1]
    : undefined
  const step = under[(letter ?? '').toUpperCase().charCodeAt(0) - 65]?.title

  if (
    step !== undefined &&
    isIn(currentsOf((await read($, plan)).steps), step)
  ) {
    // Unless it was placed again while the model was choosing.
    await put(step, one => one.step === last)
  }
}

// The goal in a row of the transcript, or null when the row is another.
const goalIn = (row: string) => {
  try {
    const { attachment } = JSON.parse(row)

    return attachment?.type === 'goal_status' &&
      typeof attachment.condition === 'string'
      ? (attachment as {
          condition: string
          met?: boolean
          sentinel?: boolean
          unfinished?: boolean
          failed?: boolean
        })
      : null
  } catch {
    return null
  }
}

const showGoal = async (
  $: EngineInterface,
  path: string,
  from: number,
  tries: number,
): Promise<void> => {
  const text = await $.fs
    .read(path, { offset: from, length: 4 * 1024 * 1024 })
    .catch(() => '')
  const row = text.split('\n').map(goalIn).findLast(one => one !== null)

  if (!row) {
    if (tries > 1) showGoalSoon($, path, from, tries - 1)
    return
  }
  // Met without a check: the user took it away.
  if (row.met && row.sentinel) {
    await update($, goal, () => NO_GOAL, { lasts: 'transcript' })
    return
  }

  const condition = oneLine(row.condition)
  const before = await read($, goal)
  const now: Goal = {
    condition,
    words: before.condition === condition ? before.words : '',
    status: row.failed
      ? 'failed'
      : row.met
        ? row.unfinished
          ? 'stopped'
          : 'met'
        : 'active',
  }
  await update($, goal, () => now, { lasts: 'transcript' })

  if (now.words !== '' || condition.length <= SHORT || !settings.summaries) return

  const said = await ask($, ASK_GOAL, `<goal>\n${row.condition}\n</goal>`)
  if (!said.isAnswered) return

  const words = titleOf(said.text)

  await update(
    $,
    goal,
    one => (one.condition === condition ? { ...one, words } : one),
    { lasts: 'transcript' },
  )
}

const showGoalSoon = (
  $: EngineInterface,
  path: string,
  from: number,
  tries: number,
) => {
  $.clock.after(500, () => {
    showGoal($, path, from, tries).catch(() => {})
  })
}

// The goal is out of a mod's reach: `GetGoal` is not among the tools of a session
// (2.1.358), and the event of the goal's rows comes without what they say. They are
// read in the transcript, where each is written a moment later: from where the file
// ends now, so that the goal of before is not taken for it.
// ponytail: a goal set before the mod was loaded shows from its next check.
const followGoal = async ($: EngineInterface) => {
  const { transcriptPath } = await $.session.info()
  const from = await $.fs.stat(transcriptPath).then(
    one => one.size,
    () => 0,
  )
  showGoalSoon($, transcriptPath, from, 6)
}

export const register: Register = (on, options) => {
  settings = options as typeof settings

  // Only for who has the tool, so not for a subagent, but for a fork.
  on('prompt.compose', async ($, e, next) => {
    const { sections } = await next(e)

    return {
      sections: e.tools.includes(OWN_TOOL)
        ? [...sections, { id: 'headway:rule', text: RULE, scope: 'session' }]
        : sections,
    }
  })

  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'set',
      title: 'Headway',
      // In the prompt from the start: behind ToolSearch it would be forgotten.
      isDeferred: false,
      description:
        'Shows the user, above the prompt, how far the work of this session is, as a bar divided into checkpoints. ' +
        'Call it at the start of any work of three or more steps, and again as soon as a checkpoint is reached or the plan changes, before going on. ' +
        'Do not call it for a question or a quick change. ' +
        'Each call replaces the whole list; a step keeps its time and note while its title stays the same, and so does the work. ' +
        'Checkpoints are results the user would recognise, 3 to 7 as a rule, not single tool calls; ' +
        'mark one done only once it is verified, and keep one in_progress while you work: its time counts from when you mark it. ' +
        'Give a done step a note: what came of it and how it was checked, or that it was not, in a few words. ' +
        "Write titles and notes in the user's language, titles of a few words, and so the description of each subagent you start, which the bar shows. " +
        "Describe your commands plainly: a small model reads the descriptions, and sums up for the user what you are doing. " +
        'When a plan is given up, send an empty list: the bar goes away.',
      inputSchema: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'The whole work, in a few words.',
          },
          language: {
            type: 'string',
            description:
              "The user's language, as a code such as en, it or pt-BR: the bar speaks it as far as it can.",
          },
          checkpoints: {
            type: 'array',
            maxItems: MAX,
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                status: { enum: ['pending', 'in_progress', 'done'] },
                note: { type: 'string' },
              },
              required: ['title', 'status'],
            },
          },
        },
        required: ['title', 'language', 'checkpoints'],
      },
    })
    const last = await $.store.get('language').catch(() => undefined)
    if (isLanguage(last)) await update($, language, now => now ?? last)
    // Taken up after it was closed, the session was not working in between.
    const { state } = await $.session.info()
    if (state?.status !== 'busy' && (await read($, work)).since !== undefined) {
      await update($, work, ({ total }) => ({ total }), { lasts: 'transcript' })
    }
    $.clock.every(60_000, () => {
      update($, minutes, now => now + 1).catch(() => {})
    })

    return next(e)
  })

  // A subagent's work is not the session's: it is not even offered the tool.
  on('tool.offer', { tool: 'mcp__headway__set' }, ($, e, next) =>
    e.agentId === undefined ? next(e) : { isOffered: false },
  )

  on('tool.call', async ($, e, next) => {
    // A subagent sent off is seen beside the step, unless they are not shown.
    if (
      e.agentId === undefined &&
      e.tool !== OWN_TOOL &&
      (e.tool !== 'Agent' || !settings.subagents)
    ) {
      untold = [...untold, labelOf(e)].slice(-40)
      if (await isOpenNow($)) tellSoon($)
    }
    if (e.agentId !== undefined && settings.subagents) {
      const id = parentOf.get(e.agentId) ?? e.agentId
      const one = (await read($, agents)).find(one => one.id === id)

      // ponytail: one not seen to start, as before the mod was loaded, is not shown.
      if (one?.status === 'running') {
        untoldOf.set(id, [...(untoldOf.get(id) ?? []), labelOf(e)].slice(-20))
        if (await isOpenNow($)) tellSoon($)
      }
    }

    return next(e)
  })

  // Answered at tool.call, ahead of the permission check: it only draws.
  on('tool.call', { tool: 'mcp__headway__set' }, async ($, e) => {
    if (e.agentId !== undefined) {
      return { deny: 'Only the main conversation sets the checkpoints.' }
    }

    const { title, language: spoken, checkpoints } = e as Record<string, unknown>
    const name = typeof title === 'string' ? oneLine(title) : ''
    const sent = parse(checkpoints)

    if (sent === null || (sent.length > 0 && name === '')) {
      return {
        deny: `Needed: title, the whole work in a few words, and checkpoints, a list of up to ${MAX} { title, status, note? }, status being pending, in_progress or done.`,
      }
    }

    if (isLanguage(spoken) && spoken !== (await read($, language))) {
      await update($, language, () => spoken)
      await $.store.set('language', spoken).catch(() => {})
    }

    const now = await $.clock.now()
    const before = await read($, plan)
    // Whoever calls is working, whatever was heard of the session's state.
    // Added up each time: closed at its work, the session loses little of it.
    const clock = { total: workedAt(await read($, work), now), since: now }
    await update($, work, () => clock, { lasts: 'transcript' })
    const after =
      sent.length === 0
        ? NO_PLAN
        : merge(before, name, sent, workedAt(clock, now))
    await update($, plan, () => after, { lasts: 'transcript' })

    const was = currentsOf(before.steps)
    const under = currentsOf(after.steps)

    // A step that starts beside another takes nothing from it.
    if (was.length === 0 || was.some(one => !isIn(under, one.title))) {
      untold = []
      await update($, activity, ({ lines }) => ({
        lines: lines.filter(one => isIn(under, one.step)),
      }))
    }

    // A subagent goes with its step; one that still runs goes to what is under way.
    const stays = (one: Agent) =>
      one.status === 'running' || isIn(under, one.step)
    let left = await read($, agents)
    if (!left.every(stays)) {
      left = await update($, agents, all => all.filter(stays))
    }
    for (const one of left) {
      if (!isIn(under, one.step)) place($, one).catch(() => {})
    }

    return {
      result: after.steps.some(one => one.isShared && one.to === workedAt(clock, now))
        ? 'Shown. A step was never in_progress, so its time is not known: mark each as you start it.'
        : 'Shown.',
    }
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    const id = started.agentId

    if (id === undefined) return started
    // One still in the list that is started again, by a message, goes on from what
    // it had, whoever sent it. One that left with its step comes as a new one.
    const before = (await read($, agents)).find(one => one.id === id)

    if (e.parentAgentId !== undefined && before === undefined) {
      parentOf.set(id, parentOf.get(e.parentAgentId) ?? e.parentAgentId)
      return started
    }
    parentOf.delete(id)

    // An agent of a workflow, or a fork, that nobody named is described by the
    // start of its prompt, which does not belong on screen.
    const isUnnamed =
      (e.workflow !== undefined || e.tool_use_id === '') &&
      e.prompt.startsWith(e.description.replace(/(…|\.{3})$/, ''))
    const given = isUnnamed ? '' : oneLine(e.description)
    const one: Agent = {
      title:
        given ||
        (isUnnamed
          ? `${(await textOf($)).agent} ${e.workflow?.agentIndex ?? ''}`.trim()
          : e.subagentType),
      ...(given === '' && { isSettled: true }),
      lines: [],
      ...before,
      id,
      step: '',
      status: 'running',
    }
    await update($, agents, all => [...all.filter(one => one.id !== id), one])
    place($, one).catch(() => {})

    return started
  })

  on('turn.complete', async ($, e, next) => {
    const one =
      e.agentId === undefined
        ? undefined
        : (await read($, agents)).find(one => one.id === e.agentId)

    if (one !== undefined) {
      const under = currentsOf((await read($, plan)).steps)
      const status = e.reason === 'answer' ? 'done' : 'failed'
      await update($, agents, all =>
        [
          ...all.filter(two => two.id !== one.id),
          ...all
            .filter(two => two.id === one.id && isIn(under, two.step))
            .map(two => ({ ...two, status }) as const),
        ],
      )
      untoldOf.delete(one.id)
    }

    return next(e)
  })

  // Finished work leaves the band when the user moves on, and so does a goal that ended.
  on('prompt.submit', async ($, e, next) => {
    if (e.isMeta || NOT_USER.includes(e.origin?.kind ?? '')) return next(e)

    const { steps } = await read($, plan)

    if (steps.length > 0 && steps.every(one => one.status === 'done')) {
      await update($, plan, () => NO_PLAN, { lasts: 'transcript' })
    }
    if ((await read($, goal)).status !== 'active') {
      await update($, goal, () => NO_GOAL, { lasts: 'transcript' })
    }

    return next(e)
  })

  on('session.append', { door: 'attachment' }, async ($, e, next) => {
    if (e.message.name === 'goal_status' && e.agentId === undefined) {
      await followGoal($).catch(() => {})
    }

    return next(e)
  })

  // The clock runs while the session works, and stops when it waits for the user.
  // ponytail: a command left alone in the background does not count as work.
  on('session.state', async ($, e, next) => {
    const isWorking = e.status === 'busy'
    const clock = await read($, work)

    if (
      isWorking !== (clock.since !== undefined) &&
      (await read($, plan)).steps.length > 0
    ) {
      const now = await $.clock.now()
      const total = workedAt(clock, now)
      await update($, work, () => (isWorking ? { total, since: now } : { total }), {
        lasts: 'transcript',
      })
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const { title: name, from, steps } = await read($, plan)

    const aim = await read($, goal)

    if (e.props.hasSurvey || (steps.length === 0 && aim.condition === '')) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const says = await textOf($)
    const open = await isOpenNow($)
    const done = steps.filter(one => one.status === 'done').length
    const currents = currentsOf(steps)

    const flip = async () => {
      await update($, isOpen, now => !(now ?? settings.open))
      tell($).catch(() => {})
    }
    // The signs say where the band goes: it grows upwards.
    let toggle = (
      <Button key="toggle" label={open ? '﹀' : '︿'} onPress={flip} />
    )

    if (e.surface === 'vscode') {
      const { Svg } = $.ui.resolve(e)
      // The caret VS Code folds its own questions with. A Button there draws its
      // label alone, so the caret is a drawing with a button of blanks over it. The
      // two share one Box: VS Code lifts the Box that holds a drawing above what
      // follows it, and the mouse would find the drawing instead of the button.
      // A blank is as wide as a digit, the cell of a Box, so the caret stays in the
      // middle whatever the font; the 6 cells keep the button from being squeezed.
      toggle = (
        <Box
          alignItems="center"
          flexWrap="nowrap"
          flexShrink={0}
          paddingLeft={1.14}
        >
          <Svg
            alt={open ? says.hide : says.show}
            width={16}
            height={16}
            source={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="${open ? 'M4 6L8 10L12 6' : 'M4 10L8 6L12 10'}"/></svg>`}
          />
          <Box
            width={0}
            marginLeft={1.14}
            flexWrap="nowrap"
            justifyContent="flex-end"
          >
            <Box
              width={6}
              flexShrink={0}
              flexWrap="nowrap"
              justifyContent="flex-end"
            >
              <Button key="toggle" label={'\u2007\u2007'} onPress={flip} />
            </Box>
          </Box>
        </Box>
      )
    }

    const row = (
      <Box alignItems="center" gap={1} flexWrap="nowrap">
        <Text weight="semibold">
          {done}/{steps.length}
        </Text>
        <Box
          alignItems="center"
          gap={1}
          flexWrap="nowrap"
          flexGrow={1}
          flexShrink={0}
          minWidth={steps.length * 2}
        >
          {steps.map(one => (
            <Box
              flexGrow={1}
              height={e.surface === 'terminal' ? 1 : 0.2}
              backgroundColor={LOOK[one.status].color}
            />
          ))}
        </Box>
        <Box marginX={2} minWidth={0}>
          <Text wrap="truncate-end">{name}</Text>
        </Box>
        {toggle}
      </Box>
    )

    // With a goal and no steps, the goal stands alone.
    const head = (
      <Box flexDirection="column" gap={0.3}>
        {steps.length > 0 && row}
        {aim.condition !== '' && (
          <Text wrap="truncate-end">
            <Text color={GOAL_LOOK[aim.status].color}>
              {GOAL_LOOK[aim.status].mark}
            </Text>{' '}
            <Text dimColor>{says.goal[aim.status]}</Text>{' '}
            {aim.words || aim.condition}
          </Text>
        )}
      </Box>
    )

    if (!open || steps.length === 0) return head

    await read($, minutes)
    const clock = await read($, work)
    const now = workedAt(clock, await $.clock.now())
    const total = (currents.length > 0 ? now : Math.max(...steps.map(one => one.to ?? 0))) - from
    const { lines, isFailed } = await read($, activity)
    const { summaries, subagents } = settings
    const helpers = (await read($, agents)).filter(
      one => subagents && isIn(currents, one.step),
    )
    // Without the summaries there may be nothing to put beside the steps.
    const isBeside = currents.length > 0 && (summaries || helpers.length > 0)
    const isWide =
      e.props.bodyColumns >= WIDE && (summaries || helpers.length > 0)
    const isWider =
      e.props.bodyColumns >= WIDER && summaries && helpers.length > 0
    const width = isWide ? (isWider ? '34%' : '50%') : '100%'
    // As tall as the steps beside it, five rows at least; with more under way, each has its title.
    const isOne = currents.length === 1
    const rows = Math.max(5, steps.length)
    const each = isOne ? rows : Math.max(2, Math.floor(rows / currents.length) - 1)

    return (
      <Box flexDirection="column" gap={0.5} paddingBottom={0.3}>
        {head}
        <Box
          flexDirection={isWide ? 'row' : 'column'}
          flexWrap="nowrap"
          columnGap={5}
          rowGap={0.5}
        >
          <Box flexDirection="column" width={width}>
            <Box justifyContent="space-between" gap={2} flexWrap="nowrap">
              <Text dimColor>{says.steps}</Text>
              <Text dimColor>
                {says.total} {inWords(total)}
              </Text>
            </Box>
            {steps.map(one => (
              <Box justifyContent="space-between" gap={2} flexWrap="nowrap">
                <Text wrap="truncate-end">
                  <Text color={LOOK[one.status].color}>
                    {LOOK[one.status].mark}
                  </Text>{' '}
                  <Text
                    weight={currents.includes(one) ? 'semibold' : 'regular'}
                    dimColor={one.status === 'pending' && !currents.includes(one)}
                  >
                    {one.title}
                  </Text>
                  {one.status === 'done' && one.note !== undefined && (
                    <Text dimColor> · {one.note}</Text>
                  )}
                </Text>
                <Box flexShrink={0}>
                  <Text dimColor>{durationOf(one, now)}</Text>
                </Box>
              </Box>
            ))}
          </Box>
          {isBeside && (
            <Box flexDirection="column" rowGap={0.3} width={isWider ? '66%' : width}>
              {!isOne && summaries && <Text dimColor>{says.activities}</Text>}
              {!isOne && summaries && isFailed && <Text dimColor>{says.failed}</Text>}
              {currents.map(({ title }) => {
                const own = lines.filter(one => summaries && one.step === title)
                // Those at work first, then the last to end.
                const its = helpers.filter(one => one.step === title)
                const running = its.filter(one => one.status === 'running')
                const sorted = [
                  ...running,
                  ...its.filter(one => one.status !== 'running').reverse(),
                ]
                const most = isOne ? 5 : 3
                const shown = sorted.slice(0, most)
                const room = Math.floor(
                  (each - shown.length) / Math.min(running.length, most),
                )

                if (!summaries && its.length === 0) return null

                return (
                  <Box
                    flexDirection={isWider ? 'row' : 'column'}
                    flexWrap="nowrap"
                    columnGap={5}
                  >
                    {(summaries || !isOne) && (
                      <Box flexDirection="column" width={isWider ? '50%' : '100%'}>
                        <Text
                          wrap="truncate-end"
                          weight={isOne ? 'regular' : 'semibold'}
                          dimColor={isOne}
                        >
                          {isOne ? says.activity : title}
                        </Text>
                        {isOne && isFailed && <Text dimColor>{says.failed}</Text>}
                        {summaries && own.length === 0 && !isFailed && (
                          <Text dimColor>
                            {isOne && its.length === 0 ? says.coming : says.quiet}
                          </Text>
                        )}
                        {own
                          .slice(-each)
                          .reverse()
                          .map(one => (
                            <Text wrap="truncate-end">
                              {one === lines.at(-1) && clock.since !== undefined ? (
                                <Text color="claude">◐</Text>
                              ) : (
                                <Text color="subtle">✓</Text>
                              )}{' '}
                              {one.text}
                            </Text>
                          ))}
                      </Box>
                    )}
                    {its.length > 0 && (
                      <Box flexDirection="column" width={isWider ? '50%' : '100%'}>
                        <Text dimColor>{says.agents}</Text>
                        {shown.map(one => (
                          <Box flexDirection="column">
                            <Text wrap="truncate-end">
                              <Text color={AGENT_LOOK[one.status].color}>
                                {AGENT_LOOK[one.status].mark}
                              </Text>{' '}
                              {one.title}
                            </Text>
                            {summaries &&
                              one.status === 'running' &&
                              one.lines
                                .slice(-Math.min(3, Math.max(1, room)))
                                .reverse()
                                .map(text => (
                                  <Box paddingLeft={2}>
                                    <Text wrap="truncate-end" dimColor>
                                      {text}
                                    </Text>
                                  </Box>
                                ))}
                          </Box>
                        ))}
                        {its.length > most && (
                          <Text dimColor>{says.more(its.length - most)}</Text>
                        )}
                      </Box>
                    )}
                  </Box>
                )
              })}
            </Box>
          )}
        </Box>
      </Box>
    )
  })
}
