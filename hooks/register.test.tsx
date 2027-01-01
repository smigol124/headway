import { expect, mock, test } from 'claude-code/testing'

// What VS Code asks of a band to put the plugin's name at its end: the owner
// wants it above, always.
const isOneRow = (boxes: { props: object }[]) =>
  boxes.every(
    ({ props }) =>
      ((props as { flexDirection?: string }).flexDirection ?? 'row') ===
        'row' &&
      !Object.keys(props).some(prop =>
        /^(width|height|minHeight|borderStyle|(margin|padding)(Y|Top|Bottom)?|justifyContent|flexGrow)$/.test(
          prop,
        ),
      ),
  )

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

const steps = (...statuses: string[]) =>
  statuses.map((status, at) => ({ title: `Step ${at + 1}`, status }))

test('the band shows done, total and the work', async ($, on) => {
  mock.clock(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))

  const set = (checkpoints: unknown) =>
    $.tool.call({
      tool: 'mcp__headway__set',
      language: 'it',
      title: 'The work',
      checkpoints,
    } as never)

  for (const surface of ['vscode', 'desktop', 'terminal'] as const) {
    // Done, current and total all differ, so none can stand for another.
    await set(steps('done', 'done', 'in_progress', 'pending', 'pending'))
    const ui = await $.ui.mount({ ...BAND, surface })
    const segments = async () =>
      (await ui.findAll({ type: 'Box' })).flatMap(({ props }) =>
        props.backgroundColor === undefined ? [] : [props.backgroundColor],
      )
    const shown = ['success', 'success', 'claude', 'subtle', 'subtle']
    // In VS Code the sign is a drawing, whose words say what the button does.
    const sign = async () =>
      surface === 'vscode'
        ? (await ui.findAll({ type: 'Svg' })).at(-1)?.props.alt
        : (await ui.find({ type: 'Button', key: 'toggle' }))?.props.label
    const [up, down] =
      surface === 'vscode'
        ? ['Mostra i passi', 'Nascondi i passi']
        : ['︿', '﹀']

    expect(await ui.find({ type: 'Text', text: /^2\/5$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^The work$/ })).toBeDefined()
    expect(await sign()).toBe(up)
    expect(await segments()).toEqual(shown)
    const boxes = await ui.findAll({ type: 'Box' })
    expect(isOneRow(boxes)).toBe(false)
    // A terminal draws whole rows alone.
    expect(boxes.some(({ props }) => props.height === 1)).toBe(
      surface === 'terminal',
    )

    // A list it cannot read leaves the one on screen.
    for (const wrong of [
      [{ title: 'x', status: 'finished' }],
      [{ title: 'x', status: 'done', note: 7 }],
      [{ title: ' ', status: 'done' }],
      steps(...Array.from({ length: 13 }, () => 'done')),
      'x',
    ]) {
      expect('deny' in ((await set(wrong)) as object)).toBe(true)
      expect(await segments()).toEqual(shown)
    }

    expect(await ui.find({ type: 'Text', text: /Step/ })).toBeUndefined()
    await ui.press({ key: 'toggle' })
    expect(await ui.find({ type: 'Text', text: /Step 5/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^The work$/ })).toBeDefined()
    expect(await sign()).toBe(down)
    await ui.press({ key: 'toggle' })

    // Work under way stays through a prompt; finished work goes.
    await $.prompt.submit({ text: 'go on' } as never)
    expect(await segments()).toEqual(shown)
    await set(steps('done', 'done'))
    expect(await ui.find({ type: 'Text', text: /2\/2/ })).toBeDefined()
    // A notification is not the user moving on, nor is another session or a mod.
    for (const kind of [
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
    ]) {
      await $.prompt.submit({ text: 'x', origin: { kind } } as never)
    }
    expect(await ui.find({ type: 'Text', text: /2\/2/ })).toBeDefined()
    await $.prompt.submit({ text: 'next' } as never)
    expect(await ui.find({ type: 'Text', text: /2\/2/ })).toBeUndefined()
    expect(await segments()).toEqual([])

    // A plan given up goes at once.
    await set(steps('done', 'pending'))
    expect(await segments()).toEqual(['success', 'subtle'])
    await set([])
    expect(await segments()).toEqual([])
    await ui.unmount()
  }
})

test('the open band tells what came of each step, and the work it took', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  on('session.state', (_, e) => ({ status: e.status }))
  const set = (title: string, ...checkpoints: object[]) =>
    $.tool.call({ tool: 'mcp__headway__set', language: 'it', title, checkpoints } as never)
  const [a, b, c, d] = ['Alpha', 'Beta', 'Gamma', 'Delta'].map(title => ({
    title,
  }))
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  // Drawn again when the time has passed: the session's own timer is not here.
  const minutes = async (count: number) => {
    await clock.advance(count * 60_000)
    await ui.press({ key: 'toggle' })
    await ui.press({ key: 'toggle' })
  }
  const has = async (text: RegExp) =>
    (await ui.find({ type: 'Text', text })) !== undefined
  const times = async () =>
    (await ui.findAll({ type: 'Text', text: /^(< 1 min|.* min|–|)$/ }))
      .filter(one => !one.text.startsWith('Totale'))
      .map(one => one.text)

  await set(
    'One',
    { ...a, status: 'in_progress' },
    { ...b, status: 'pending' },
    { ...c, status: 'pending' },
    { ...d, status: 'pending' },
  )
  expect(await has(/^Totale/)).toBe(false)
  await ui.press({ key: 'toggle' })
  expect(await has(/^Totale < 1 min$/)).toBe(true)
  expect(await has(/^Passi$/)).toBe(true)

  // Waiting for the user is not work, whatever the wait is for.
  await minutes(60)
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  await minutes(500)
  await $.session.state({ status: 'busy' })
  await minutes(5)
  await $.session.state({ status: 'idle' })
  await minutes(700)
  expect(await has(/^Totale 1 h 5 min$/)).toBe(true)
  expect(await times()).toEqual(['1 h 5 min', '', '', ''])
  await $.session.state({ status: 'busy' })

  // The title may be said better on the way: the work is the same.
  const first = await set(
    'Two',
    { ...a, status: 'done', note: 'Seen on screen' },
    { ...b, status: 'pending', note: 'Not yet' },
    { ...c, status: 'pending' },
    { ...d, status: 'pending' },
  )
  expect(await has(/^✓ Alpha · Seen on screen$/)).toBe(true)
  expect(await has(/^○ Beta$/)).toBe(true)
  await minutes(6)
  // Beta was never said to start: it had the time since Alpha ended. Gamma ended
  // with it, and its own time is not known. Without a note the old one stays.
  const second = await set(
    'Two',
    { ...a, status: 'done' },
    { ...b, status: 'done' },
    { ...c, status: 'done' },
    { ...d, status: 'in_progress' },
  )
  expect((first as { result: string }).result).toBe('Shown.')
  expect(/never in_progress/.test((second as { result: string }).result)).toBe(
    true,
  )
  await minutes(3)
  // What is under way first, then what is done from the last.
  expect(await times()).toEqual(['3 min', '–', '6 min', '1 h 5 min'])
  expect(await has(/^✓ Alpha · Seen on screen$/)).toBe(true)
  expect(await has(/^Totale 1 h 14 min$/)).toBe(true)

  // Taken up again, a step goes on from the time it had; to do again, it starts
  // anew; one whose time was not known starts from nothing.
  const all = async (...statuses: string[]) =>
    set('Two', ...[a, b, c, d].map((one, at) => ({ ...one, status: statuses[at] })))
  await all('done', 'in_progress', 'done', 'done')
  await minutes(2)
  await all('done', 'done', 'in_progress', 'done')
  await minutes(1)
  expect(await times()).toEqual(['1 min', '3 min', '8 min', '1 h 5 min'])
  await all('done', 'done', 'done', 'pending')
  await all('done', 'done', 'done', 'in_progress')
  await minutes(4)
  await all('done', 'done', 'done', 'done')
  // All done, the total rests.
  await minutes(30)
  expect(await times()).toEqual(['4 min', '1 min', '8 min', '1 h 5 min'])
  expect(await has(/^Totale 1 h 21 min$/)).toBe(true)
  expect(await has(/^Attività/)).toBe(false)

  // One that ends with the step under way had no time of its own, and the note
  // of before is not what came of it.
  await set('Five', { title: 'M', status: 'in_progress', note: 'Old' })
  await minutes(5)
  await set('Five', { title: 'M', status: 'done' }, { title: 'N', status: 'done' })
  expect(await times()).toEqual(['–', '5 min'])
  expect(await has(/Old/)).toBe(false)
  // Nor had one that ends while another goes on.
  await set('Six', { title: 'P', status: 'in_progress' }, { title: 'Q', status: 'pending' })
  await minutes(5)
  await set('Six', { title: 'P', status: 'in_progress' }, { title: 'Q', status: 'done' })
  expect(await times()).toEqual(['5 min', '–'])
  await set('Two', { ...a, status: 'in_progress' })
  await minutes(65)
  await set('Two', { ...a, status: 'done', note: 'Seen on screen' })

  // Two steps of one title keep each its own.
  await set('Two', { ...a, status: 'done' }, { ...a, status: 'in_progress' })
  await minutes(10)
  await set('Two', { ...a, status: 'done' }, { ...a, status: 'done', note: 'B' })
  expect(await times()).toEqual(['10 min', '1 h 5 min'])
  expect(await has(/^✓ Alpha · B$/)).toBe(true)

  // Other work, other steps: from the start. What was done before is not timed.
  await set('Three', { title: 'X', status: 'done' }, { title: 'Y', status: 'in_progress' })
  await minutes(2)
  expect(await has(/^Totale 2 min$/)).toBe(true)
  expect(await times()).toEqual(['2 min', ''])

  // A line break would make two rows of one.
  await set('Uno\nDue', { title: 'Tre\nQ', status: 'done', note: 'x\n\ny' })
  expect(await has(/^Uno Due$/)).toBe(true)
  expect(await has(/^✓ Tre Q · x y$/)).toBe(true)
  expect(await has(/\n/)).toBe(false)
  await ui.unmount()

  // Side by side when there is room, one over the other when there is not.
  await set('Four', { title: 'Z', status: 'in_progress' })
  for (const [bodyColumns, wanted] of [
    [157, ['50%', '50%', '100%']],
    [60, ['100%', '100%', '100%']],
  ] as const) {
    const props = { ...BAND.props, bodyColumns }
    const one = await $.ui.mount({ ...BAND, props, surface: 'vscode' })
    const widths = (await one.findAll({ type: 'Box' })).map(
      box => box.props.width,
    )
    expect(widths.filter(is => typeof is === 'string')).toEqual([...wanted])
    await one.unmount()
  }
})

test('Haiku tells what is being done for the step, while the band is open', async ($, on) => {
  const clock = mock.clock(on)
  const asked: { model?: string; prompt: string }[] = []
  let answer: string | null = '- Prova dei casi\n```\n2. "Correzione dei totali".\n='
  let wait = 0
  on('session.state', (_, e) => ({ status: e.status }))
  on('tool.call', () => ({ result: '' }) as never)
  on('session.surfaces', () => ({ value: ['vscode'] }) as never)
  on('model.complete', async (_, e) => {
    // The titles are looked at too: that is tried in agents.test.tsx.
    if (/short texts? of a progress bar/.test((e as { system: string }).system)) return { value: { isAnswered: false } } as never
    asked.push(e as never)
    const text = answer
    if (wait > 0) await clock.sleep(wait)

    return {
      value:
        text === null
          ? { isAnswered: false, reason: 'api-error', status: 529 }
          : { isAnswered: true, text, usage: {} },
    } as never
  })
  const set = (...statuses: string[]) =>
    $.tool.call({
      tool: 'mcp__headway__set',
      language: 'it',
      title: 'The work',
      checkpoints: steps(...statuses),
    } as never)
  let id = 0
  const call = (tool: string, input: object) =>
    $.tool.call({ tool, tool_use_id: `t${++id}`, ...input } as never)
  const run = (description: string) => call('Bash', { command: 'x', description })
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  const lines = async () =>
    (await ui.findAll({ type: 'Text', text: /^[◐✓] (?!Step)/ })).map(
      one => one.text,
    )
  const has = async (text: RegExp) =>
    (await ui.find({ type: 'Text', text })) !== undefined

  // With no plan there is nothing to tell; closed, nobody reads it.
  await run('Before the plan')
  await set('in_progress', 'pending')
  await run('Run it')
  await call('Read', { file_path: 'C:\\SECRET\\a.ts' })
  await call('Bash', { command: 'SECRET' })
  await call('Grep', { pattern: 'SECRET', description: 'SECRET' })
  await call('WebFetch', { url: 'https://x/?key=SECRET', prompt: 'SECRET' })
  await call('mcp__a__write_card', { description: 'SECRET', file_path: 'SECRET' })
  await call('Bash', { description: 'SECRET', agentId: 'a1' })
  await clock.advance(60_000)
  expect(asked.length).toBe(0)

  // Opened, it tells at once all that was done since the step began.
  await ui.press({ key: 'toggle' })
  await clock.settle()
  expect(asked.length).toBe(1)
  expect(asked[0]?.model).toBe('haiku')
  const prompt = asked[0]?.prompt ?? ''
  for (const part of ['The work', 'Step 1', '- Bash Run it\n', '- Read a.ts\n', '- write_card']) {
    expect(prompt.includes(part)).toBe(true)
  }
  expect(prompt.includes('Before the plan')).toBe(false)
  expect(prompt.includes('SECRET')).toBe(false)
  expect(await lines()).toEqual(['◐ Correzione dei totali', '✓ Prova dei casi'])

  // Then at most once in a while, with all that came meanwhile, and what it said.
  answer = 'Terza cosa'
  await run('One')
  await clock.advance(10_000)
  await run('Two')
  expect(asked.length).toBe(1)
  await clock.advance(5_000)
  expect(asked.length).toBe(2)
  expect(asked[1]?.prompt.includes('Correzione dei totali\n')).toBe(true)
  expect(asked[1]?.prompt.endsWith('- Bash One\n- Bash Two')).toBe(true)
  expect((await lines())[0]).toBe('◐ Terza cosa')
  await clock.advance(1_000)
  await set('in_progress', 'pending')
  await run('Later')
  await clock.advance(10_000)
  expect(asked.length).toBe(2)
  await clock.advance(5_000)
  expect(asked[2]?.prompt.endsWith('Since then:\n- Bash Later')).toBe(true)
  asked.pop()

  // Opened with nothing new to tell, it asks nothing.
  await ui.press({ key: 'toggle' })
  await ui.press({ key: 'toggle' })
  await clock.advance(60_000)
  expect(asked.length).toBe(2)

  // A subagent's calls are not told.
  await call('Bash', { command: 'x', description: 'Agent', agentId: 'a1' })
  await clock.advance(20_000)
  expect(asked.length).toBe(2)

  // Nothing new, no line; and when the session stops nothing is under way.
  answer = '='
  await run('Three')
  await clock.advance(15_000)
  expect(asked.length).toBe(3)
  expect((await lines()).length).toBe(4)
  await $.session.state({ status: 'idle' })
  expect((await lines())[0]).toBe('✓ Terza cosa')
  await $.session.state({ status: 'busy' })

  // What comes while Haiku answers waits for the next time.
  answer = 'Quarta cosa'
  wait = 20_000
  await run('Four')
  await clock.advance(16_000)
  await run('Five')
  await clock.advance(16_000)
  expect(asked.length).toBe(4)
  await clock.advance(20_000)
  expect(asked.length).toBe(5)
  expect(asked[4]?.prompt.endsWith('Since then:\n- Bash Five')).toBe(true)

  // An answer for a step that is over is dropped, and the new step starts clean.
  await run('Six')
  await set('done', 'in_progress')
  await clock.advance(30_000)
  expect(await lines()).toEqual([])
  expect(await has(/^In arrivo…$/)).toBe(true)
  // Nor does it wait there for the step to be taken up again.
  await set('in_progress', 'pending')
  expect(await lines()).toEqual([])
  await set('done', 'in_progress')

  // Nor is its failure the new step's.
  answer = null
  await set('in_progress', 'pending')
  await run('Late')
  await clock.advance(16_000)
  await set('done', 'in_progress')
  await clock.advance(20_000)
  expect(asked.at(-1)?.prompt.endsWith('Since then:\n- Bash Late')).toBe(true)
  expect(await has(/^Riassunto non riuscito$/)).toBe(false)

  // No answer is said, and does not stop the next one.
  wait = 0
  await run('Seven')
  await clock.advance(15_000)
  expect(asked.at(-1)?.prompt.endsWith('Since then:\n- Bash Seven')).toBe(true)
  expect(await has(/^Riassunto non riuscito$/)).toBe(true)
  answer = 'A\nUno solo\nDue righe\nTre righe\nQuattro righe'
  await run('Eight')
  await clock.advance(15_000)
  expect(await has(/^Riassunto non riuscito$/)).toBe(false)
  expect(await lines()).toEqual(['◐ Tre righe', '✓ Due righe', '✓ Uno solo'])

  // Five lines at most, or as many as the steps.
  await run('Nine')
  await clock.advance(15_000)
  expect((await lines()).length).toBe(5)

  await set('done', 'in_progress', ...Array.from({ length: 5 }, () => 'pending'))
  expect((await lines()).length).toBe(6)

  // A step does not start with the failure of the one before.
  answer = null
  await run('Last')
  await clock.advance(15_000)
  expect(await has(/^Riassunto non riuscito$/)).toBe(true)
  await set('done', 'done', 'in_progress')
  expect(await has(/^Riassunto non riuscito$/)).toBe(false)

  // Closed again, no more is asked, not even of what was waiting.
  const count = asked.length
  await run('Ten')
  await ui.press({ key: 'toggle' })
  await run('Eleven')
  await clock.advance(60_000)
  expect(asked.length).toBe(count)
  await ui.unmount()
})

test('with more steps under way, each has its own activity', async ($, on) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  let answer =
    'Step B is about it: so I say\nC: Di nessuno\nA: Prima cosa\n- Step B: Seconda cosa\nb: "Terza cosa".'
  on('session.state', (_, e) => ({ status: e.status }))
  on('tool.call', () => ({ result: '' }) as never)
  on('session.surfaces', () => ({ value: ['vscode'] }) as never)
  on('model.complete', async (_, e) => {
    // The titles are looked at too: that is tried in agents.test.tsx.
    if (/short texts? of a progress bar/.test((e as { system: string }).system)) return { value: { isAnswered: false } } as never
    asked.push((e as { prompt: string }).prompt)
    const text = answer
    if (wait > 0) await clock.sleep(wait)

    return { value: { isAnswered: true, text, usage: {} } } as never
  })
  const set = (...statuses: string[]) =>
    $.tool.call({
      tool: 'mcp__headway__set',
      language: 'it',
      title: 'The work',
      checkpoints: steps(...statuses),
    } as never)
  let id = 0
  let wait = 0
  const call = () =>
    $.tool.call({
      tool: 'Bash',
      tool_use_id: `t${++id}`,
      description: `Call ${id}`,
    } as never)
  const run = async () => {
    await call()
    await clock.advance(15_000)
  }
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  // The right column: what stands from its heading on.
  const column = async () => {
    const all = (await ui.findAll({ type: 'Text' })).map(one => one.text)

    return all
      .slice(all.findIndex(one => one.startsWith('Attività')))
      .filter((one, at, texts) => !/^[◐✓]$|· $/.test(one) && !/· $/.test(texts[at - 1] ?? ''))
  }

  await set('in_progress', 'in_progress', 'pending')
  await ui.press({ key: 'toggle' })
  expect(await column()).toEqual([
    'Attività dei passi',
    'Step 1',
    'Nessuna attività recente',
    'Step 2',
    'Nessuna attività recente',
  ])
  const bold = (await ui.findAll({ type: 'Text', text: /^Step \d$/ })).map(
    one => `${one.text} ${one.props.weight}`,
  )
  expect(bold.slice(0, 3)).toEqual([
    'Step 1 semibold',
    'Step 2 semibold',
    'Step 3 regular',
  ])

  // What has no letter, or that of no step, is not a line; the newest is under way.
  await run()
  expect(
    asked[0]?.includes(
      'Step A: Step 1\nLines already shown for it:\n(none)\nStep B: Step 2\n',
    ),
  ).toBe(true)
  expect(await column()).toEqual([
    'Attività dei passi',
    'Step 1',
    '✓ Prima cosa',
    'Step 2',
    '◐ Terza cosa',
    '✓ Seconda cosa',
  ])

  // A busy step does not push out the lines of a quiet one.
  for (let at = 0; at < 6; at++) {
    answer = `B: Uno ${at}\nB: Due ${at}\nB: Tre ${at}`
    await run()
  }
  expect(asked[1]?.includes('Step A: Step 1\nLines already shown for it:\nPrima cosa\nStep B')).toBe(true)
  expect((await column()).slice(1)).toEqual([
    'Step 1',
    '✓ Prima cosa',
    'Step 2',
    '◐ Tre 5',
    '✓ Due 5',
  ])

  // As many lines as the steps leave room for.
  await set('in_progress', 'in_progress', ...Array.from({ length: 10 }, () => 'pending'))
  expect((await column()).length).toBe(3 + 1 + 5)

  // The one that ends takes its lines away; the other keeps its own.
  await set('done', 'in_progress', 'pending')
  expect(await column()).toEqual([
    'Attività del passo · Step 2',
    '◐ Tre 5',
    '✓ Due 5',
    '✓ Uno 5',
    '✓ Tre 4',
    '✓ Due 4',
  ])
  await set('in_progress', 'in_progress', 'pending')
  expect((await column()).slice(1, 3)).toEqual([
    'Step 1',
    'Nessuna attività recente',
  ])

  // One that starts beside another takes nothing from it: neither what is not told
  // yet, nor what Haiku is about to say.
  await set('in_progress')
  answer = 'A) 12 cose fatte'
  await call()
  await set('in_progress', 'in_progress')
  await clock.advance(15_000)
  expect(asked.at(-1)?.endsWith(`Since then:\n- Bash Call ${id}`)).toBe(true)
  expect((await column()).slice(1, 3)).toEqual(['Step 1', '◐ 12 cose fatte'])
  await set('in_progress')
  answer = 'Ultima cosa'
  wait = 5_000
  await run()
  await set('in_progress', 'in_progress')
  await clock.advance(5_000)
  expect((await column())[2]).toBe('◐ Ultima cosa')

  // One that ends while Haiku answers has no line left behind; the other has its own.
  answer = 'A: Della prima\nB: Della seconda'
  await run()
  await set('done', 'in_progress')
  await clock.advance(5_000)
  await set('in_progress', 'in_progress')
  expect(await column()).toEqual([
    'Attività dei passi',
    'Step 1',
    'Nessuna attività recente',
    'Step 2',
    '◐ Della seconda',
  ])
  await ui.unmount()
})

test('beside a step, its subagents and what they do', async ($, on) => {
  const clock = mock.clock(on)
  const asked: { system: string; prompt: string }[] = []
  // What Haiku answers, by what it is asked: the step of a task, the lines of the
  // subagents, those of the steps.
  let step: string | null = 'B'
  let theirs: string | null = '='
  const efforts = new Set<string>()
  let wait = 0
  on('session.state', (_, e) => ({ status: e.status }))
  on('tool.call', () => ({ result: '' }) as never)
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('agent.spawn', (_, e) => {
    const { name: agentId } = e as { name?: string }

    return (agentId === undefined ? { deny: 'No' } : { model: 'm', agentId }) as never
  })
  on('session.surfaces', () => ({ value: ['vscode'] }) as never)
  on('model.complete', async (_, e) => {
    const { system, prompt, effort } = e as unknown as { system: string; prompt: string; effort: string }
    // Its title is looked at too: that is tried in agents.test.tsx.
    if (/short texts? of a progress bar/.test(system)) return { value: { isAnswered: false } } as never
    asked.push({ system, prompt })
    efforts.add(effort)
    const text = /gives a task/.test(system) ? step : /helpers at work/.test(system) ? theirs : '='
    if (wait > 0) await clock.sleep(wait)

    return {
      value:
        text === null
          ? { isAnswered: false, reason: 'api-error', status: 529 }
          : { isAnswered: true, text, usage: {} },
    } as never
  })
  const of = (about: RegExp) => asked.filter(one => about.test(one.system)).map(one => one.prompt)
  const set = (...statuses: string[]) =>
    $.tool.call({
      tool: 'mcp__headway__set',
      language: 'it',
      title: 'The work',
      checkpoints: steps(...statuses),
    } as never)
  const spawn = async (id: string | undefined, description: string, more = {}) => {
    const started = await $.agent.spawn({
      tool_use_id: 't',
      prompt: 'SECRET',
      description,
      subagentType: 'Explore',
      name: id,
      ...more,
    } as never)
    await clock.settle()

    return started
  }
  const end = async (agentId: string, reason = 'answer') =>
    $.turn.complete({ agentId, reason, answer: 'a' } as never)
  let id = 0
  const call = (agentId: string | undefined, description: string) =>
    $.tool.call({
      tool: 'Bash',
      tool_use_id: `t${++id}`,
      command: 'SECRET',
      description,
      agentId,
    } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  const column = async () => {
    const all = (await ui.findAll({ type: 'Text' })).map(one => one.text)

    return all
      .slice(all.findIndex(one => one.startsWith('Attività')))
      .filter((one, at, texts) => !/^[◐✓✕]$|· $/.test(one) && !/· $/.test(texts[at - 1] ?? ''))
  }
  const NONE = 'Nessuna attività recente'
  const aloneAt = (step: number) => [`Attività del passo · Step ${step}`, 'In arrivo…']
  const BESIDE = ['Attività del passo · Step 1', NONE]

  // One refused, or another subagent's own, is not shown; what the engine answers
  // comes back whole.
  await set('in_progress', 'pending')
  await ui.press({ key: 'toggle' })
  expect(await spawn(undefined, 'Refused')).toEqual({ deny: 'No' } as never)
  expect(await column()).toEqual(aloneAt(1))
  const started = await spawn('a1', 'Read\nit all')
  expect(started).toEqual({ model: 'm', agentId: 'a1' } as never)
  await spawn('a2', '')
  await spawn('a1b', 'Inner', { parentAgentId: 'a1' })
  await spawn('a1c', 'Inner still', { parentAgentId: 'a1b' })
  expect(await column()).toEqual([...BESIDE, 'Subagenti', '◐ Read it all', '◐ Explore'])
  // The only step under way needs nobody to choose it.
  expect(asked.length).toBe(0)

  // What each does is told of it alone, that of its own subagents with it.
  theirs = 'A: Lettura\nB: Ricerca\nA: Verifica\nHelper A: Terza\nA: Quarta'
  await call('a1', 'One')
  await call('a2', 'Two')
  await call('a1b', 'Three')
  await call('a1c', 'Four')
  await call('unseen', 'SECRET')
  await $.tool.call({ tool: 'Agent', tool_use_id: 'a', description: 'SECRET' } as never)
  await clock.advance(15_000)
  expect(asked.map(one => one.prompt)).toEqual([
    'Work: The work\n' +
      'Helper A: Read it all\nLines already shown for it:\n(none)\nSince then:\n- Bash One\n- Bash Three\n- Bash Four\n' +
      'Helper B: Explore\nLines already shown for it:\n(none)\nSince then:\n- Bash Two\n',
  ])
  expect(await column()).toEqual([
    ...BESIDE,
    'Subagenti',
    '◐ Read it all',
    'Quarta',
    '◐ Explore',
    'Ricerca',
  ])
  // With the session's own calls, two are asked: neither has what is the other's.
  await call(undefined, 'Mine')
  await call('a2', 'Five')
  await clock.advance(15_000)
  expect(asked.length).toBe(3)
  expect(asked.filter(one => /Bash Mine/.test(one.prompt)).length).toBe(1)
  expect(asked.some(one => /Mine[^]*Five|Five[^]*Mine/.test(one.prompt))).toBe(false)
  expect(asked[2]?.prompt.includes('Helper A: Explore\nLines already shown for it:\nRicerca\nSince')).toBe(true)

  // At its end one has its title alone, below those at work; the last comes first.
  // Started again, it goes on from what it had. No answer costs it nothing.
  await end('a2', 'aborted')
  expect((await column()).slice(3)).toEqual(['◐ Read it all', 'Quarta', 'Terza', 'Verifica', '✕ Explore'])
  await end('a1')
  expect((await column()).slice(3)).toEqual(['✓ Read it all', '✕ Explore'])
  await end('unseen')
  await spawn('a1', 'Said again', { resume: { agentId: 'a1' } })
  theirs = null
  await call('a1', 'Six')
  await clock.advance(15_000)
  expect((await column()).slice(3)).toEqual(['◐ Read it all', 'Quarta', 'Terza', 'Verifica', '✕ Explore'])
  theirs = '='

  // More than fit are counted.
  for (const at of [3, 4, 5, 6, 7]) await spawn(`a${at}`, `Task ${at}`)
  expect((await column()).slice(3)).toEqual([
    '◐ Read it all',
    'Quarta',
    ...[3, 4, 5, 6].map(at => `◐ Task ${at}`),
    '+ 2 altri',
  ])

  // A step that is over takes those that ended; one still at work goes to what is
  // under way.
  for (const at of [3, 4, 5, 6, 7]) await end(`a${at}`)
  await set('done', 'in_progress')
  await clock.settle()
  expect((await column()).slice(2)).toEqual(['Subagenti', '◐ Read it all', 'Quarta', 'Terza', 'Verifica'])
  await set('in_progress', 'pending')
  await clock.settle()
  expect((await column()).slice(2)).toEqual(['Subagenti', '◐ Read it all', 'Quarta', 'Terza', 'Verifica'])
  await end('a1')
  await set('done', 'in_progress')
  expect(await column()).toEqual(aloneAt(2))

  // With more steps under way Haiku says whose a task is, by the titles alone; the
  // last one has it until then, or if there is no answer.
  await set('in_progress', 'in_progress', 'in_progress', 'pending')
  const before = asked.length
  wait = 5_000
  await spawn('b1', 'Second')
  const at = async () => {
    const all = await column()

    // With room for a column of theirs, the subagents of a step stand under its name.
    return ['Second', 'Third'].map(task =>
      all
        .slice(0, all.findIndex(one => one.endsWith(task)))
        .findLast(one => one.startsWith('Subagenti · '))
        ?.slice('Subagenti · '.length),
    )
  }
  expect((await at())[0]).toBe('Step 3')
  expect(asked.slice(before).map(one => one.prompt)).toEqual([
    'Step A: Step 1\nStep B: Step 2\nStep C: Step 3\nTask: Second',
  ])
  await clock.advance(5_000)
  expect(await column()).toEqual([
    'Attività dei passi',
    'Step 1',
    NONE,
    'Step 2',
    NONE,
    'Step 3',
    NONE,
    'Subagenti · Step 2',
    '◐ Second',
  ])
  step = null
  await spawn('b2', 'Third')
  await clock.advance(5_000)
  expect(await at()).toEqual(['Step 2', 'Step 3'])
  // An answer that comes when that step is over does not count.
  await end('b2')
  await end('b1')
  step = 'step a.'
  await spawn('b3', 'Third')
  await set('done', 'in_progress', 'in_progress', 'pending')
  await clock.advance(5_000)
  expect((await at())[1]).toBe('Step 3')

  // One that ends when nothing is under way leaves.
  await set('done', 'done', 'done')
  await end('b3')
  await set('done', 'done', 'in_progress')
  expect(await column()).toEqual(aloneAt(3))
  await ui.unmount()

  // Beside the steps' activity when there is room, under it when there is less.
  wait = 0
  await spawn('c1', 'Wide')
  for (const [bodyColumns, wanted] of [
    [157, ['34%', '66%', '50%', '100%', '50%', '100%']],
    [119, ['50%', '50%', '100%', '100%']],
    [60, ['100%', '100%', '100%', '100%']],
  ] as const) {
    const one = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns }, surface: 'vscode' })
    const widths = (await one.findAll({ type: 'Box' })).map(box => box.props.width)
    expect(widths.filter(is => typeof is === 'string')).toEqual([...wanted])
    await one.unmount()
  }
  expect(asked.some(one => one.prompt.includes('SECRET'))).toBe(false)
  expect(of(/activity lines/).length + of(/gives a task/).length).toBe(asked.length)

  // Not left to think: it costs more than the lines themselves.
  expect([...efforts]).toEqual(['low'])
})

test('the goal stands under the bar, in a few words', async ($, on) => {
  const clock = mock.clock(on)
  const efforts = new Set<string>()
  const asked: string[] = []
  // As long as one may be to stand as it is, and one character more.
  const SHORT = `All tests pass, ${'x'.repeat(44)}`
  const LONG = `Finish the list,\nall of it, ${'x'.repeat(33)}`
  const LONG_LINE = LONG.replace('\n', ' ')
  let answer: string | null = null
  let wait = 0
  const lasts = new Set<string | undefined>()
  // A new session has no transcript yet.
  let file = ''
  let reads = 0
  on('state.set', (_, e, next) => {
    if (e.key === 'goal') lasts.add(e.lasts)

    return next(e)
  })
  on('session.info', () => ({ value: { transcriptPath: 'C:\\t.jsonl' } }) as never)
  on('fs.stat', () => {
    if (file === '') throw new Error('ENOENT')

    return { value: { size: file.length } } as never
  })
  on('fs.read', (_, e) => {
    const { offset = 0 } = e as { offset?: number }
    reads++
    if (file === '') throw new Error('ENOENT')

    return { value: file.slice(offset) } as never
  })
  on('tool.call', () => ({ result: '' }) as never)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.surfaces', () => ({ value: ['vscode'] }) as never)
  on('model.complete', async (_, e) => {
    // The titles are looked at too: that is tried in agents.test.tsx.
    if (/short texts? of a progress bar/.test((e as { system: string }).system)) return { value: { isAnswered: false } } as never
    asked.push((e as { prompt: string }).prompt)
    efforts.add((e as { effort: string }).effort)
    const text = answer
    if (wait > 0) await clock.sleep(wait)

    return {
      value:
        text === null
          ? { isAnswered: false, reason: 'api-error', status: 529 }
          : { isAnswered: true, text, usage: {} },
    } as never
  })
  const append = (name: string, more = {}) =>
    $.session.append({
      door: 'attachment',
      origin: { kind: 'engine' },
      uuid: 'u',
      message: { type: 'attachment', name, role: 'user', content: [] },
      ...more,
    } as never)
  // The event comes first, and the row is written after.
  const tell = async (row: object, wait = 100) => {
    await append('goal_status')
    await clock.advance(wait)
    const attachment = { type: 'goal_status', ...row }
    // Rows that only speak of a goal, and one still being written.
    file += `${JSON.stringify({ attachment })}\n`
    file += `${JSON.stringify({ message: { attachment: { ...attachment, condition: 'Told' } } })}\n`
    file += `${JSON.stringify({ attachment: { type: 'file', condition: 'A file' } })}\n{"attachment":{"type":"goal_status","condi`
    await clock.advance(1_000)
    await clock.settle()
  }
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  const shown = async () =>
    (await ui.findAll({ type: 'Text', text: /^[◎✓] \/goal/ })).map(
      one => one.text,
    )
  const user = () => $.prompt.submit({ text: 'next' } as never)
  let language = 'it'
  const set = (...statuses: string[]) =>
    $.tool.call({
      tool: 'mcp__headway__set',
      language,
      title: 'The work',
      checkpoints: steps(...statuses),
    } as never)

  // Another attachment, or a subagent's, has nothing to read.
  await append('file')
  await append('goal_status', { agentId: 'a1' })
  await clock.advance(5_000)
  expect(reads).toBe(0)
  expect(await ui.findAll({ type: 'Box' })).toEqual([])

  // The session speaks Italian, and has no steps.
  await set()

  // Short, it stands as it is, with no plan and nothing to open.
  expect([SHORT.length, LONG.length]).toEqual([60, 61])
  await tell({ met: false, sentinel: true, condition: SHORT }, 1_200)
  expect(await shown()).toEqual([`◎ /goal: ${SHORT}`])
  expect(asked.length).toBe(0)
  expect(await ui.find({ type: 'Button', key: 'toggle' })).toBeUndefined()
  expect(isOneRow(await ui.findAll({ type: 'Box' }))).toBe(false)

  // It is there with the steps too, closed and open; and stays while not met.
  await set('done', 'in_progress')
  expect(await shown()).toEqual([`◎ /goal: ${SHORT}`])
  await ui.press({ key: 'toggle' })
  expect(await shown()).toEqual([`◎ /goal: ${SHORT}`])
  await ui.press({ key: 'toggle' })
  await user()
  expect(await shown()).toEqual([`◎ /goal: ${SHORT}`])
  await tell({ met: false, condition: SHORT, reason: 'Not yet' })
  expect(await shown()).toEqual([`◎ /goal: ${SHORT}`])

  // Met, it says so until the user moves on: a message of the engine is not that.
  // The row of before is still the last one when it is first looked for.
  await tell({ met: true, condition: SHORT, reason: 'They do' }, 1_200)
  expect(await shown()).toEqual([`✓ /goal raggiunto: ${SHORT}`])
  await set('done', 'done')
  await $.prompt.submit({ text: 'x', isMeta: true } as never)
  expect(await shown()).toEqual([`✓ /goal raggiunto: ${SHORT}`])
  expect(await ui.find({ type: 'Text', text: /^2\/2$/ })).toBeDefined()
  await user()
  expect(await shown()).toEqual([])

  // It may end without being met, and does not say it was.
  for (const [row, says] of [
    [{ met: true, unfinished: true }, '■ /goal interrotto: Ends'],
    [{ met: false, failed: true }, '✕ /goal irraggiungibile: Ends'],
  ] as const) {
    await tell({ met: false, sentinel: true, condition: 'Ends' })
    await tell({ ...row, condition: 'Ends', reason: 'x' })
    expect((await ui.findAll({ type: 'Text', text: /^. \/goal/ })).map(one => one.text)).toEqual([says])
    await user()
    expect(await ui.findAll({ type: 'Box' })).toEqual([])
    await set('done', 'done')
    await user()
  }

  // Long, it is as written until Haiku has said it, asked again at the next check.
  await tell({ met: false, sentinel: true, condition: LONG })
  expect(asked.length).toBe(1)
  expect(asked[0]?.includes(LONG_LINE)).toBe(true)
  expect(await shown()).toEqual([`◎ /goal: ${LONG_LINE}`])
  answer = '\n"Finire tutta\nla lista."\n\nWait, let me put it in Italian: ...'
  await tell({ met: false, condition: LONG, reason: 'Not yet' })
  expect(asked.length).toBe(2)
  expect(await shown()).toEqual(['◎ /goal: Finire tutta la lista'])
  await tell({ met: false, condition: LONG, reason: 'Not yet' })
  expect(asked.length).toBe(2)
  expect(await shown()).toEqual(['◎ /goal: Finire tutta la lista'])

  // Told again while the first answer is on its way, it is asked for once.
  wait = 5_000
  await tell({ met: false, sentinel: true, condition: `${LONG}, twice` })
  await tell({ met: false, condition: `${LONG}, twice`, reason: 'Not yet' })
  expect(asked.length).toBe(3)
  expect(await shown()).toEqual([`◎ /goal: ${LONG_LINE}, twice`])
  await clock.advance(10_000)
  expect(asked.length).toBe(3)
  expect(await shown()).toEqual(['◎ /goal: Finire tutta la lista'])

  // Another takes its place, with its own words, even while Haiku says the one
  // before; taken away, it goes at once.
  answer = 'Too late'
  await tell({ met: false, sentinel: true, condition: `${LONG}, again` })
  await tell({ met: false, sentinel: true, condition: 'Another' })
  await clock.advance(10_000)
  expect(await shown()).toEqual(['◎ /goal: Another'])
  await tell({ met: true, sentinel: true, condition: 'Another' })
  expect(await shown()).toEqual([])

  // Two at once, their rows written together: the last one is the goal, though the
  // first is looked for again after the second is found.
  await append('goal_status')
  await clock.advance(100)
  await append('goal_status')
  await clock.advance(450)
  for (const condition of ['First', 'Second']) {
    file += `\n${JSON.stringify({ attachment: { type: 'goal_status', met: false, condition } })}\n`
  }
  await clock.advance(100)
  expect(await shown()).toEqual(['◎ /goal: Second'])
  await clock.advance(1_000)
  expect(await shown()).toEqual(['◎ /goal: Second'])
  await tell({ met: true, sentinel: true, condition: 'Second' })

  // In any other language the labels are English.
  language = 'en'
  await set()
  for (const [row, says, color] of [
    [{ met: false, sentinel: true }, '◎ /goal: Ends', 'claude'],
    [{ met: true }, '✓ /goal reached: Ends', 'success'],
    [{ met: true, unfinished: true }, '■ /goal stopped: Ends', 'warning'],
    [{ met: false, failed: true }, '✕ /goal out of reach: Ends', 'error'],
  ] as const) {
    await tell({ ...row, condition: 'Ends' })
    expect((await ui.findAll({ type: 'Text', text: /^. \/goal/ })).map(one => one.text)).toEqual([says])
    // The name of the command is of the colour of its mark.
    expect((await ui.findAll({ type: 'Text', text: /^\/goal/ })).map(one => one.props.color)).toEqual([color])
  }
  await user()

  // A row that never comes is not waited for without end.
  const before = reads
  await append('goal_status')
  await clock.advance(60_000)
  expect(reads - before).toBe(6)
  expect(await shown()).toEqual([])
  // Kept with the conversation: it is there when this is taken up again.
  expect([...lasts]).toEqual(['transcript'])
  await ui.unmount()
  expect([...efforts]).toEqual(['low'])
})

test('the language is the last one used here, whatever comes with it', async ($, on) => {
  mock.clock(on)
  let kept: unknown = 'it'
  let writes = 0
  on('store.get', () => ({ value: kept }) as never)
  on('store.set', (_, e) => {
    kept = (e as { value: unknown }).value
    writes++

    return { value: undefined } as never
  })
  on('tool.register', () => ({ value: { tool: 'mcp__headway__set' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { state: { status: 'idle' } } }) as never)
  const start = () =>
    $.session.start({ cwd: 'x', surface: 'vscode', isInteractive: true } as never)
  const set = (language?: string) =>
    $.tool.call({
      tool: 'mcp__headway__set',
      language,
      title: 'The work',
      checkpoints: steps('in_progress'),
    } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  const label = async () => (await ui.findAll({ type: 'Svg' })).at(-1)?.props.alt

  await start()
  await set()
  expect(await label()).toBe('Mostra i passi')
  await set('it')
  expect(writes).toBe(0)
  await set('en')
  expect(await label()).toBe('Show the steps')
  expect([kept, writes]).toEqual(['en', 1])
  await set('it-CH')
  expect(await label()).toBe('Mostra i passi')
  // Without labels of its own, a language has the English ones.
  await set('fr')
  expect(await label()).toBe('Show the steps')
  expect([kept, writes]).toEqual(['fr', 3])
  // What is no language changes nothing, said or kept.
  for (const wrong of ['', 'it_IT', 'it is Italian', undefined]) {
    await set(wrong)
    kept = wrong
    await start()
    expect(await label()).toBe('Show the steps')
  }
  expect(writes).toBe(3)
  // Another session spoke Italian since: loaded again, this one keeps its own.
  kept = 'it'
  await start()
  expect(await label()).toBe('Show the steps')
})

test('it takes nothing from the session, and offers its tool', async ($, on) => {
  const clock = mock.clock(on)
  const tools: { name: string; isDeferred?: boolean; inputSchema?: unknown }[] = []
  let writes = 0
  const lasts = new Set<string | undefined>()
  let status = 'idle'
  on('tool.register', (_, e) => {
    tools.push(e)

    return { value: { tool: 'mcp__headway__set' } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('session.info', () => ({ value: { state: { status } } }) as never)
  on('tool.offer', () => ({ isOffered: true }))
  on('state.set', (_, e, next) => {
    if (e.key !== 'minutes' && e.key !== 'isOpen') {
      writes++
      // The activity is of the moment, and so the last request: the session taken up
      // again starts another.
      // The language is the machine's, not the conversation's.
      if (!['activity', 'asked', 'language', 'rest'].includes(e.key)) lasts.add(e.lasts)
    }

    return next(e)
  })
  // Bash's own shape: another would have the engine skip a hook that changes it.
  const result = { stdout: 'r', stderr: '', interrupted: false }
  const ran = { result, text: 't', context: ['c'] }
  on('tool.call', () => ran as never)
  on('prompt.submit', (_, e) => ({ text: e.text, context: ['c'] }) as never)
  on('turn.complete', (_, e) => ({ text: e.answer }))

  const start = { cwd: 'C:\\x', surface: 'vscode', isInteractive: true }
  expect(await $.session.start(start as never)).toEqual({ cwd: 'C:\\x' })
  expect(tools.length).toBe(1)
  expect(tools[0]?.name).toBe('set')
  expect(tools[0]?.isDeferred).toBe(false)
  // The labels are only in the languages it asks for.
  const { properties, required } = tools[0]?.inputSchema as any
  expect(properties.language.type).toBe('string')
  expect(required).toEqual(['title', 'language', 'checkpoints'])
  expect(properties.waiting.properties.for.enum).toEqual(['user', 'session', 'other'])
  expect(properties.waiting.required).toEqual(['for', 'what'])

  // What the engine answers comes back whole.
  const got = await $.tool.call({
    tool: 'Bash',
    command: 'x',
    tool_use_id: 't1',
  } as never)
  expect((got as typeof ran).result).toEqual(result)
  expect((got as typeof ran).text).toBe('t')
  expect((got as typeof ran).context).toEqual(['c'])
  const sent = await $.prompt.submit({ text: 'hi' } as never)
  expect(sent).toEqual({ text: 'hi', context: ['c'] } as never)
  const ended = await $.turn.complete({ answer: 'a', reason: 'answer' } as never)
  expect(ended.text).toBe('a')
  await $.session.state({ status: 'busy' })
  await $.session.state({ status: 'idle' })
  // A session that never used the band has nothing written in it.
  expect(writes).toBe(0)

  // Subagents are not offered the tool, and refused if they call it.
  const offer = (agentId?: string) =>
    $.tool.offer({ tool: 'mcp__headway__set', agentId } as never)
  expect((await offer()).isOffered).toBe(true)
  expect((await offer('a1')).isOffered).toBe(false)
  const set = (input: object) =>
    $.tool.call({
      tool: 'mcp__headway__set',
      language: 'it',
      title: 'The work',
      ...input,
    } as never)
  const mine = await set({ checkpoints: steps('done', 'in_progress') })
  expect((mine as { deny?: string }).deny).toBeUndefined()
  await $.session.state({ status: 'idle' })
  await $.session.state({ status: 'busy' })
  // Kept with the conversation: it is there when this is taken up again.
  expect([...lasts]).toEqual(['transcript'])
  const theirs = await set({ checkpoints: steps('done'), agentId: 'a1' })
  expect('deny' in (theirs as object)).toBe(true)

  // The whole work must have a title.
  const untitled = await set({ title: ' ', checkpoints: steps('done') })
  expect('deny' in (untitled as object)).toBe(true)

  // Taken up again after days, the days are not work.
  await clock.advance(5 * 60_000)
  await $.session.start(start as never)
  await clock.advance(40 * 60_000)
  await set({ checkpoints: steps('done', 'in_progress') })

  // The times of the open band move on by themselves.
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  await ui.press({ key: 'toggle' })
  expect(await ui.find({ type: 'Text', text: /^< 1 min$/ })).toBeDefined()
  await clock.advance(3 * 60_000)
  expect(await ui.find({ type: 'Text', text: /^3 min$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Totale 3 min$/ })).toBeDefined()
  await ui.unmount()

  // Loaded again while it works, it goes on; closed at its work, what was done up to
  // the last call is still there.
  status = 'busy'
  await $.session.start(start as never)
  await clock.advance(2 * 60_000)
  const total = async () => {
    const band = await $.ui.mount({ ...BAND, surface: 'vscode' })
    const [text] = await band.findAll({ type: 'Text', text: /^Totale/ })
    await band.unmount()

    return text?.text
  }
  expect(await total()).toBe('Totale 5 min')
  await set({ checkpoints: steps('done', 'in_progress') })
  status = 'idle'
  await $.session.start(start as never)
  await clock.advance(40 * 60_000)
  expect(await total()).toBe('Totale 5 min')

  // The survey has the place to itself.
  const props = { ...BAND.props, hasSurvey: true }
  const asked = await $.ui.mount({ ...BAND, props, surface: 'vscode' })
  expect(await asked.find({ type: 'Button', key: 'toggle' })).toBeUndefined()
  await asked.unmount()
})
