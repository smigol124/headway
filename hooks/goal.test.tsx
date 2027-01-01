import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'headway',
  component: 'AbovePrompt',
  requestId: 'above-prompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: true,
    maxRows: 48,
    bodyColumns: 157,
    scroll: { offset: 0, bodyRows: 48 },
    view: {},
  },
} as const
const LONG = 'All the tests of the monthly totals pass and the summary of December is that of the bank'

type Row = Record<string, unknown>
const goal = (condition: string, more: Row = {}): Row => ({
  attachment: { type: 'goal_status', met: false, condition, ...more },
})
const MET = { met: true }
const GONE = { met: true, sentinel: true }

// A conversation as the engine writes it: each row after the one before, unless it says
// whose it is.
const written = (...rows: Row[]) =>
  rows
    .map((row, at) =>
      JSON.stringify({ uuid: `row-${at}-`, parentUuid: at > 0 ? `row-${at - 1}-` : null, ...row }),
    )
    .join('\n') + '\n'

const bytes = (text: string) => new TextEncoder().encode(text)

const kit = async ($: any, on: any, { settings = {}, words = null as string | null } = {}) => {
  const clock = mock.clock(on)
  const kept: Record<string, unknown> = { settings, language: 'it' }
  const k = { file: bytes(''), reads: 0, wait: 0, words, asked: [] as string[] }
  on('store.get', (_: any, e: any) => ({ value: kept[e.key] }))
  on('store.set', (_: any, e: any) => {
    kept[e.key] = e.value
    return { value: undefined }
  })
  on('session.info', () => ({ value: { transcriptPath: 't', state: { status: 'idle' } } }))
  on('session.surfaces', () => ({ value: ['vscode'] }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('tool.register', () => ({ value: undefined }))
  on('session.state', (_: any, e: any) => ({ status: e.status }))
  on('tool.call', () => ({ result: '' }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('fs.stat', () => ({ value: { size: k.file.length } }))
  on('fs.read', async (_: any, { offset = 0, length = Infinity }: any) => {
    k.reads++
    const text = new TextDecoder().decode(k.file.subarray(offset, offset + length))
    // The engine's own limit, on what it answers: a character cut has become a longer one.
    if (bytes(text).length > 4 * 1024 * 1024) return { deny: 'too long' }
    if (k.wait > 0) await clock.sleep(k.wait)
    return { value: text }
  })
  on('model.complete', (_: any, e: any) => {
    if (!e.prompt.startsWith('<goal>')) return { value: { isAnswered: false, reason: 'refused' } }
    k.asked.push(e.prompt)
    return { value: k.words === null ? { isAnswered: false, reason: 'refused' } : { isAnswered: true, text: k.words, usage: {} } }
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  const line = async () =>
    (await ui.findAll({ type: 'Text', text: /^. \/goal/ })).map((one: any) => one.text)
  const start = async () => {
    await $.session.start({ cwd: 'x', surface: 'vscode', isInteractive: true })
    await clock.settle()
  }
  // The engine tells of a row, and writes it a moment later.
  const tell = async (row: Row) => {
    await $.session.append({
      door: 'attachment',
      origin: { kind: 'engine' },
      uuid: 'u',
      message: { type: 'attachment', name: 'goal_status', role: 'user', content: [] },
    })
    k.file = bytes(new TextDecoder().decode(k.file) + written(row))
    await clock.advance(500)
    await clock.settle()
  }
  const set = (...statuses: string[]) =>
    $.tool.call({
      tool: 'mcp__headway__set',
      language: 'it',
      title: 'The work',
      checkpoints: statuses.map((status, at) => ({ title: `Step ${at + 1}`, status })),
    })
  return { k, kept, clock, ui, line, start, tell, set }
}

// Closed in the middle of a turn, a session comes back with what was kept at the end of
// the one before; the engine goes by the transcript.
for (const [name, kept, rows, shown] of [
  ['set in the turn that was cut', null, [goal('A')], ['◎ /goal: A']],
  ['checked since', null, [goal('A'), {}, goal('A', { reason: 'Not yet' }), {}], ['◎ /goal: A']],
  ['another in its place', goal('A'), [goal('A'), goal('B'), {}], ['◎ /goal: B']],
  ['met', goal('A'), [goal('A'), goal('A', MET)], ['✓ /goal raggiunto: A']],
  ['out of reach', goal('A'), [goal('A'), goal('A', { failed: true })], ['✕ /goal irraggiungibile: A']],
  ['taken away', goal('A'), [goal('A'), goal('A', GONE)], []],
  ['met, and the user has moved on', null, [goal('A'), goal('A', MET), {}], []],
  ['out of reach, and the user has moved on', null, [goal('A'), goal('A', { failed: true }), {}], []],
  ['another in its place, met too', goal('A'), [goal('B'), goal('B', MET)], []],
  ['in force after a compaction', null, [goal('B'), { parentUuid: null }, goal('A'), {}], ['◎ /goal: A']],
  // The engine writes again one still in force, a moment after it starts anew.
  ['not in force after a compaction', null, [goal('B'), { parentUuid: null }, {}], []],
  ['kept, with the compaction cut in the middle', goal('A'), [goal('A'), { parentUuid: null }], ['◎ /goal: A']],
  ['left behind by a rewind', null, [{}, goal('A'), {}, { parentUuid: 'row-0-' }], []],
  ['of before a rewind', null, [goal('A'), {}, goal('B'), { parentUuid: 'row-1-' }], ['◎ /goal: A']],
  ['spoken of, or a subagent’s', null, [goal('A'), { message: goal('D') }, { ...goal('B'), isSidechain: true }, { ...goal('C'), uuid: undefined }], ['◎ /goal: A']],
] as const) {
  test(`at the start, a goal ${name}`, async ($, on) => {
    const { k, line, start, tell } = await kit($, on)
    if (kept) await tell(kept)
    const before = await line()
    expect(before.length).toBe(kept ? 1 : 0)
    // The last row is one still being written.
    k.file = bytes(`${written(...rows)}{"uuid":"x","attachm`)
    await start()
    expect(await line()).toEqual([...shown])
  })
}

test('at the start, a goal far back is found, by parts', async ($, on) => {
  const { k, line, start } = await kit($, on)
  // Whole requests stand between the rows, a character of more bytes at every edge.
  const filler = { blob: '€'.repeat(1_500_000) }
  const row = written(goal('Più lontano', { reason: 'x'.repeat(2_000) }), {}, {}, {}).split('\n')
  const far = row.slice(1).flatMap(one => [JSON.stringify(filler), one])
  k.file = bytes([JSON.stringify(filler), row[0], ...far].join('\n'))
  expect(k.file.length > 16_000_000).toBe(true)
  await start()
  expect(await line()).toEqual(['◎ /goal: Più lontano'])
  expect(k.reads >= 4).toBe(true)

  // Wherever the edge of a part falls in the row of the goal.
  for (const after of [3_997_000, 3_999_000, 3_999_990]) {
    k.reads = 0
    k.file = bytes(`${written(goal(`Cut ${after}`, { reason: 'x'.repeat(4_000) }))}${' '.repeat(after)}`)
    await start()
    expect(k.reads).toBe(2)
    expect(await line()).toEqual([`◎ /goal: Cut ${after}`])
  }
})

test('at the start, what is looked through for a goal has an end', async ($, on) => {
  const { k, line, start } = await kit($, on)
  await start()
  expect(k.reads).toBe(0)
  k.file = bytes('x'.repeat(40_000_000))
  await start()
  expect(k.reads).toBe(8)
  // Where the conversation starts there is nothing further back.
  k.reads = 0
  k.file = bytes(`${'x'.repeat(9_000_000)}\n${written({}, {})}`)
  await start()
  expect(k.reads).toBe(1)
  expect(await line()).toEqual([])
})

test('a goal set while the start looks for one is not undone', async ($, on) => {
  const { k, clock, line, start, tell } = await kit($, on)
  k.file = bytes(written(goal('Old')))
  k.wait = 5_000
  // Nobody waits for it either: the first turn waits for the start.
  await start()
  expect([k.reads, await line()]).toEqual([1, []])
  k.wait = 0
  await tell(goal('New'))
  expect(await line()).toEqual(['◎ /goal: New'])
  await clock.advance(5_000)
  await clock.settle()
  expect(await line()).toEqual(['◎ /goal: New'])
})

test('the goal has the words it had when the session is taken up', async ($, on) => {
  const { k, clock, line, start, tell } = await kit($, on, { words: 'The totals' })
  await tell(goal(LONG))
  await clock.settle()
  expect([await line(), k.asked.length]).toEqual([['◎ /goal: The totals'], 1])
  await start()
  expect([await line(), k.asked.length]).toEqual([['◎ /goal: The totals'], 1])
})

test('after /clear the goal is told in the language used here', async ($, on) => {
  // No start for a conversation cleared, and nothing of the state is left.
  const { kept, line, tell } = await kit($, on)
  // Under way it is /goal in any language: one that ended tells them apart.
  const met = async (condition: string) => {
    await tell(goal(condition))
    await tell(goal(condition, MET))
    return line()
  }
  expect(await met('A')).toEqual(['✓ /goal raggiunto: A'])
  kept.language = 'en'
  expect(await met('B')).toEqual(['✓ /goal reached: B'])
})

test('a long goal without its words has them at the next step, or as the summaries are turned on', async ($, on) => {
  const { k, clock, ui, line, tell, set } = await kit($, on)
  await tell(goal(LONG))
  expect([await line(), k.asked.length]).toEqual([[`◎ /goal: ${LONG}`], 1])
  await set('in_progress')
  await clock.settle()
  expect([await line(), k.asked.length]).toEqual([[`◎ /goal: ${LONG}`], 2])
  await ui.press({ key: 'toggle' })
  await ui.press({ key: 'settings' })
  await clock.settle()
  await ui.select({ key: 'setting summaries', value: 'false' })
  k.words = 'The totals'
  k.asked = []
  await set('in_progress')
  await clock.settle()
  expect([await line(), k.asked.length]).toEqual([[`◎ /goal: ${LONG}`], 0])
  await ui.select({ key: 'setting summaries', value: 'true' })
  await clock.settle()
  expect([await line(), k.asked.length]).toEqual([['◎ /goal: The totals'], 1])
})

test('a long goal as it was written takes two rows at most, and one with the band closed', async ($, on) => {
  const { k, clock, ui, tell, set } = await kit($, on, { settings: { wrap: true } })
  const look = async () => {
    const { props } = (await ui.find({ type: 'Text', text: /^◎ \/goal/ }))!
    return [props.wrap, props.maxLines]
  }
  await set('in_progress')
  await tell(goal(LONG))
  expect(await look()).toEqual(['truncate-end', undefined])
  await ui.press({ key: 'toggle' })
  expect(await look()).toEqual([undefined, 2])
  k.words = 'The totals'
  await tell(goal(LONG))
  await clock.settle()
  expect(await look()).toEqual(['wrap', undefined])
  await tell(goal('Short'))
  expect(await look()).toEqual(['wrap', undefined])
})

test('with a goal and no steps, only what the engine says is waited for', async ($, on) => {
  const { k, ui, start } = await kit($, on)
  k.file = bytes(written(goal('Short')))
  await start()
  const says = async () => (await ui.findAll({ type: 'Text', text: /^⏸/ })).map((one: any) => one.text.slice(3))
  await $.session.state({ status: 'busy' } as never)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' } as never)
  expect(await says()).toEqual(['Aspetta te: un permesso'])
  await $.session.state({ status: 'idle' } as never)
  expect(await says()).toEqual([])
  // The steps go as the user moves on, and what was waited for with them.
  await $.tool.call({ tool: 'mcp__headway__set', language: 'it', title: 'W', checkpoints: [{ title: 'S', status: 'done' }], waiting: { for: 'session', what: 'Invoices' } } as never)
  await $.session.state({ status: 'idle' } as never)
  expect(await says()).toEqual(["Aspetta un'altra sessione: Invoices"])
  await $.prompt.submit({ text: 'x' } as never)
  expect(await says()).toEqual([])
})
