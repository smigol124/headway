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
const steps = (...statuses: string[]) =>
  statuses.map((status, at) => ({ title: `Step ${at + 1}`, status }))

const kit = async ($: any, on: any, language = 'it') => {
  const clock = mock.clock(on)
  const k = { isRefused: false, step: 'B', theirs: '=', mine: '=' as string | null, wait: 0, asked: [] as string[], how: [] as any[], named: [] as string[], into: [] as (string | undefined)[], title: '' as string | null }
  on('session.state', (_: any, e: any) => ({ status: e.status }))
  on('tool.call', () => ({ result: '' }) as never)
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('agent.spawn', (_: any, e: any) => ({ model: 'm', agentId: e.resume?.agentId ?? e.name }) as never)
  on('model.complete', async (_: any, e: any) => {
    const isTitle = /title of a task/.test(e.system)
    if (isTitle) {
      k.named.push(e.prompt)
      k.into.push(/its title in (.+)\.$/m.exec(e.system)?.[1])
    } else {
      k.asked.push(e.prompt)
      k.how.push(e)
    }
    if (k.isRefused) throw new Error('model not allowed')
    if (isTitle && k.wait > 0) await clock.sleep(k.wait)
    if (isTitle) return { value: k.title === null ? { isAnswered: false, reason: 'api-error', status: 529 } : { isAnswered: true, text: k.title, usage: {} } } as never
    const text = /gives a task/.test(e.system) ? k.step : /helpers at work/.test(e.system) ? k.theirs : k.mine
    if (k.wait > 0) await clock.sleep(k.wait)

    return {
      value:
        text === null
          ? { isAnswered: false, reason: 'api-error', status: 529 }
          : { isAnswered: true, text, usage: {} },
    } as never
  })
  const set = (...statuses: string[]) =>
    $.tool.call({ tool: 'mcp__headway__set', language, title: 'The work', checkpoints: steps(...statuses) } as never)
  const spawn = async (id: string, description: string, more = {}) => {
    await $.agent.spawn({ tool_use_id: 't', prompt: 'SECRET', description, subagentType: 'Explore', name: id, ...more } as never)
    await clock.settle()
  }
  const end = (agentId: string, reason = 'answer') => $.turn.complete({ agentId, reason, answer: 'a' } as never)
  let id = 0
  const call = (agentId: string | undefined, description: string) =>
    $.tool.call({ tool: 'Bash', tool_use_id: `t${++id}`, command: 'SECRET', description, agentId } as never)
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  const texts = async () => {
    const all = await ui.findAll({ type: 'Text' })
    return all.slice(all.findIndex((one: any) => one.text.startsWith('Attività')))
  }
  const column = async () => (await texts()).map((one: any) => one.text).filter((one: string) => !/^[◐✓✕]$/.test(one))
  return { k, clock, set, spawn, end, call, ui, texts, column }
}

test('in another language the labels are English', async ($, on) => {
  const { k, clock, set, spawn, call, ui } = await kit($, on, 'en')
  const all = async () => (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
  const sign = async () => (await ui.find({ type: 'Svg' })).props.alt
  await set('in_progress')
  expect(await sign()).toBe('Show the steps')
  await ui.press({ key: 'toggle' })
  expect(await sign()).toBe('Hide the steps')
  expect(await all()).toEqual(
    ['0/1', 'The work', 'Steps', 'Total < 1 min', '◐ Step 1', '◐', 'Step 1', '< 1 min', 'Activity of the step', 'Coming…'],
  )
  await spawn('a1', 'SEC', { workflow: { agentIndex: 4 } })
  for (let at = 2; at <= 6; at++) await spawn(`a${at}`, `T${at}`)
  expect((await all()).slice(8)).toEqual(
    ['Activity of the step', 'No recent activity', 'Subagents', '◐ Agent 4', '◐', '◐ T2', '◐', '◐ T3', '◐', '◐ T4', '◐', '◐ T5', '◐', '+ 1 more'],
  )
  await spawn('a7', 'T7')
  expect((await all()).at(-1)).toBe('+ 2 more')
  await set('in_progress', 'in_progress')
  k.mine = null
  await call(undefined, 'x')
  await clock.advance(15_000)
  const texts = await all()
  expect(texts.includes('Activity of the steps')).toBe(true)
  expect(texts.includes('Summary failed')).toBe(true)
})

const HEAD = ['Attività del passo', 'Nessuna attività recente', 'Subagenti']

test('to the right one, added to what it had, the newest kept', async ($, on) => {
  const { k, clock, set, spawn, end, call, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  await spawn('a2', 'Second')
  k.theirs = 'A: Voce uno'
  await call('a2', 'x')
  await clock.advance(15_000)
  expect(await column()).toEqual([...HEAD, '◐ First', '◐ Second', 'Voce uno'])
  await end('a1')
  for (let at = 2; at <= 14; at++) {
    k.theirs = `A: Voce ${at}`
    await call('a2', 'x')
    await clock.advance(15_000)
  }
  expect((await column()).slice(3)).toEqual(['◐ Second', 'Voce 14', 'Voce 13', 'Voce 12', '✓ First'])
  expect(k.asked.at(-1)?.includes('it:\nVoce 9\nVoce 10\nVoce 11\nVoce 12\nVoce 13\nSince')).toBe(true)
})

test('with one asked about, a line without a letter beside one with it is left out', async ($, on) => {
  const { k, clock, set, spawn, call, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  k.mine = 'Non sono sicuro\nA: Una cosa'
  await call(undefined, 'x')
  await clock.advance(15_000)
  expect(await column()).toEqual(['Attività del passo', '◐ Una cosa'])
})

test('what a subagent does while Haiku answers is told after', async ($, on) => {
  const { k, clock, set, spawn, call, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  k.wait = 20_000
  await call('a1', 'One')
  await clock.advance(15_000)
  await call('a1', 'Two')
  await clock.advance(15_000)
  expect(k.asked.length).toBe(1)
  await clock.advance(5_000)
  await clock.advance(15_000)
  expect(k.asked.length).toBe(2)
})

test('the steps and the subagents are asked at once', async ($, on) => {
  const { k, clock, set, spawn, call, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  k.wait = 5_000
  await call('a1', 'One')
  await call(undefined, 'Two')
  await clock.advance(15_000)
  expect(k.asked.length).toBe(2)
})

test('the letter as Haiku may write it, with two steps', async ($, on) => {
  const { k, set, spawn, ui, column } = await kit($, on)
  await set('in_progress', 'in_progress')
  await ui.press({ key: 'toggle' })
  k.step = '**Step a**'
  await spawn('a1', 'First')
  const NONE = 'Nessuna attività recente'
  expect(await column()).toEqual(['Attività dei passi', 'Step 1', NONE, 'Subagenti', '◐ First', 'Step 2', NONE])
})

test('an answer in words leaves it to the last', async ($, on) => {
  const { k, set, spawn, ui, column } = await kit($, on)
  await set('in_progress', 'in_progress', 'in_progress')
  await ui.press({ key: 'toggle' })
  k.step = 'Because it is not clear'
  await spawn('a1', 'First')
  expect((await column()).slice(-2)).toEqual(['Subagenti', '◐ First'])
})

test('an answer for a step that is over does not hide it', async ($, on) => {
  const { k, clock, set, spawn, ui, column } = await kit($, on)
  await set('in_progress', 'in_progress', 'in_progress')
  await ui.press({ key: 'toggle' })
  k.step = 'A'
  k.wait = 5_000
  await spawn('a1', 'First')
  await set('done', 'in_progress', 'in_progress')
  await clock.advance(5_000)
  expect((await column()).slice(-2)).toEqual(['Subagenti', '◐ First'])
})

test('the session does not wait for Haiku to place one', async ($, on) => {
  const { k, clock, set, spawn, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  k.wait = 5_000
  let isBack = false
  set('done', 'in_progress', 'in_progress').then(() => (isBack = true))
  await clock.settle()
  expect(isBack).toBe(true)
  await clock.advance(5_000)
})

test('of many calls the last are told, also those made while closed', async ($, on) => {
  const { k, clock, set, spawn, call, ui, column } = await kit($, on)
  await set('in_progress')
  await spawn('a1', 'First')
  k.theirs = 'A: Lettura'
  await call('a1', 'closed')
  await ui.press({ key: 'toggle' })
  await clock.settle()
  expect((await column()).slice(3)).toEqual(['◐ First', 'Lettura'])
  for (let at = 1; at <= 25; at++) await call('a1', `n${at}`)
  await clock.advance(15_000)
  expect(k.asked.at(-1)?.includes('Since then:\n- Bash n6\n')).toBe(true)
  expect(k.asked.at(-1)?.endsWith('- Bash n25\n')).toBe(true)
})

test('one that ended stays while its step does', async ($, on) => {
  const { set, spawn, end, ui, column } = await kit($, on)
  await set('in_progress', 'pending')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  await end('a1')
  await set('in_progress', 'pending', 'pending')
  expect(await column()).toEqual([...HEAD, '✓ First'])
})

test('the end of an inner one is not that of the outer', async ($, on) => {
  const { set, spawn, end, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  await spawn('a1b', 'Inner', { parentAgentId: 'a1' })
  await end('a1b')
  expect(await column()).toEqual([...HEAD, '◐ First'])
})

test('an error and a refusal are no success', async ($, on) => {
  const { set, spawn, end, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  for (const reason of ['error', 'refusal']) {
    await spawn(reason, reason)
    await end(reason, reason)
  }
  expect((await column()).slice(3)).toEqual(['✕ refusal', '✕ error'])
})

test('five fit with one step and three with more, and none is counted at the bound', async ($, on) => {
  const { k, set, spawn, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  for (let at = 1; at <= 5; at++) await spawn(`a${at}`, `T${at}`)
  expect((await column()).slice(3)).toEqual(['◐ T1', '◐ T2', '◐ T3', '◐ T4', '◐ T5'])
  await set('in_progress', 'in_progress')
  expect((await column()).slice(3, 8)).toEqual(['Subagenti', '◐ T1', '◐ T2', '◐ T3', '+ 2 altri'])
})

test('the thirteenth is told next', async ($, on) => {
  const { k, clock, set, spawn, call, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  for (let at = 1; at <= 13; at++) {
    await spawn(`a${at}`, `T${at}`)
    await call(`a${at}`, 'x')
  }
  await clock.advance(15_000)
  await clock.advance(15_000)
  expect(k.asked.at(-1)?.startsWith('Work: The work\nHelper A: T13\n')).toBe(true)
})

test('side by side from 120 cells on', async ($, on) => {
  const { set, spawn, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  await ui.unmount()
  for (const [bodyColumns, wanted] of [
    [120, ['row nowrap', 'row nowrap']],
    [119, ['row nowrap', 'column nowrap']],
    [60, ['column nowrap', 'column nowrap']],
  ] as const) {
    const one = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns }, surface: 'vscode' })
    const boxes = (await one.findAll({ type: 'Box' })).filter((box: any) => box.props.columnGap === 5)
    expect(boxes.map(({ props }: any) => `${props.flexDirection} ${props.flexWrap}`)).toEqual([...wanted])
    await one.unmount()
  }
})

test('colours, weights and one row each', async ($, on) => {
  const { k, clock, set, spawn, end, call, ui, texts } = await kit($, on)
  const looks = async () =>
    (await texts()).map(({ text, props }: any) =>
      [text, props.color, props.weight, props.dimColor && 'dim', props.wrap && 'cut'].filter(Boolean).join(' '),
    )
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  await spawn('a2', 'Second')
  await end('a2', 'error')
  k.theirs = 'A: Lettura'
  await call('a1', 'x')
  await clock.advance(15_000)
  expect(await looks()).toEqual([
    'Attività del passo regular dim cut',
    'Nessuna attività recente dim',
    'Subagenti dim',
    '◐ First cut',
    '◐ claude',
    'Lettura dim cut',
    '✕ Second cut',
    '✕ subtle',
  ])
  expect((await ui.findAll({ type: 'Box' })).filter((box: any) => box.props.paddingLeft === 2).length).toBe(1)
  await set('in_progress', 'in_progress')
  expect((await looks()).filter((one: string) => /^Step/.test(one))).toEqual(['Step 1 semibold cut', 'Step 2 semibold cut'])
})

test('with all done and one still at work, the steps keep their half', async ($, on) => {
  const { set, spawn, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  await set('done')
  const widths = (await ui.findAll({ type: 'Box' })).map((box: any) => box.props.width)
  expect(widths.filter((is: unknown) => typeof is === 'string')).toEqual(['50%'])
})

test('the mark of one that ended is quiet', async ($, on) => {
  const { set, spawn, end, ui, texts } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  await end('a1')
  expect((await texts()).filter((one: any) => one.text === '✓').map((one: any) => one.props.color)).toEqual(['subtle'])
})

test('both are told what not to say, with room to answer', async ($, on) => {
  const { k, clock, set, spawn, call, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  await call('a1', 'One')
  await call(undefined, 'Two')
  await clock.advance(15_000)
  expect((k as any).how.map((one: any) => [/no file, command or tool names/.test(one.system), one.maxTokens])).toEqual([[true, 400], [true, 400]])
})

test('one that ended is not asked about, and starts clean when it is called back', async ($, on) => {
  const { k, clock, set, spawn, end, call, ui, column } = await kit($, on)
  await set('in_progress', 'pending')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  await call('a1', 'OldWork')
  await end('a1')
  await call('a1', 'LateWork')
  await clock.advance(15_000)
  expect(k.asked).toEqual([])
  await set('done', 'in_progress')
  await spawn('a1', 'First', { resume: { agentId: 'a1' } })
  await call('a1', 'NewWork')
  await clock.advance(15_000)
  expect(k.asked.length).toBe(1)
  expect(/NewWork/.test(k.asked[0] ?? '')).toBe(true)
  expect(/OldWork|LateWork|SECRET/.test(k.asked[0] ?? '')).toBe(false)
  expect(await column()).toEqual([...HEAD, '◐ First'])
})

test('one called back is itself, whoever calls it', async ($, on) => {
  const { k, clock, set, spawn, end, call, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'Outer')
  await spawn('a1b', 'Inner', { parentAgentId: 'a1' })
  await end('a1b')
  // The inner one, by the main conversation: it has a row of its own from now on.
  await spawn('a1b', 'Inner', { resume: { agentId: 'a1b' } })
  await call('a1b', 'x')
  await clock.advance(15_000)
  expect(k.asked.at(-1)?.split('\n')[1]).toBe('Helper A: Inner')
  // The outer one, by the inner: it keeps its row.
  await end('a1')
  await spawn('a1', 'Outer', { resume: { agentId: 'a1' }, parentAgentId: 'a1b' })
  await call('a1', 'x')
  await clock.advance(15_000)
  expect(k.asked.at(-1)?.split('\n')[1]).toBe('Helper A: Outer')
  expect((await column()).slice(3)).toEqual(['◐ Inner', '◐ Outer'])
})

for (const what of ['end', 'start'] as const) {
  test(`an ${what} while the steps are being set is not lost`, async ($, on) => {
    let gate: Promise<void> | undefined
    let open = () => {}
    let reached = () => {}
    const here = new Promise<void>(done => (reached = done))
    on('state.set', { plugin: 'headway', key: 'agents' } as never, async (_, e, next) => {
      const mine = gate
      if (mine) {
        gate = undefined
        reached()
        await mine
      }
      return next(e)
    })
    const { clock, set, spawn, end, ui, column } = await kit($, on)
    await set('in_progress', 'pending')
    await ui.press({ key: 'toggle' })
    await spawn('old', 'Old')
    await end('old')
    await spawn('a1', 'Runs')
    gate = new Promise<void>(done => (open = done))
    const setting = set('done', 'in_progress')
    await here
    if (what === 'end') await end('a1')
    else await spawn('a2', 'New')
    open()
    await setting
    await clock.settle()
    if (what === 'end') expect(await column()).not.toContain('◐ Runs')
    else expect(await column()).toContain('◐ New')
  })
}

test('of two choices of its step the last holds, whichever answers first', async ($, on) => {
  const { k, clock, set, spawn, ui, column } = await kit($, on)
  await set('in_progress', 'in_progress', 'in_progress', 'pending')
  await ui.press({ key: 'toggle' })
  k.step = 'A'
  k.wait = 10_000
  await spawn('a1', 'First')
  k.step = 'C'
  k.wait = 1_000
  await set('in_progress', 'in_progress', 'done', 'in_progress')
  await clock.advance(1_000)
  await clock.advance(10_000)
  expect((await column()).slice(-2)).toEqual(['Subagenti', '◐ First'])
})

test('one that nobody named does not show the start of its prompt', async ($, on) => {
  const { set, spawn, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  const prompt = 'The key is 123, use it'
  await spawn('a1', 'The key is 12', { prompt, workflow: { runId: 'wf_1', agentIndex: 4 } })
  await spawn('a2', 'The key…', { prompt, tool_use_id: '' })
  await spawn('a3', 'Named', { prompt, workflow: { runId: 'wf_1', agentIndex: 5 } })
  // A call of the session has a title of its own, however its prompt begins.
  await spawn('a4', 'The key', { prompt })
  await spawn('a5', '', { prompt })
  expect((await column()).slice(3)).toEqual(['◐ Agente 4', '◐ Agente', '◐ Named', '◐ The key', '◐ Explore'])
})

test('the last to end comes first, and one left out is said in the singular', async ($, on) => {
  const { set, spawn, end, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  for (let at = 1; at <= 6; at++) await spawn(`a${at}`, `T${at}`)
  for (const at of [3, 1, 2]) await end(`a${at}`)
  expect((await column()).slice(3)).toEqual(['◐ T4', '◐ T5', '◐ T6', '✓ T2', '✓ T1', '+ 1 altro'])
})

test('a failure is said under the heading of the activity', async ($, on) => {
  const { k, clock, set, call, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  k.mine = null
  await call(undefined, 'x')
  await clock.advance(15_000)
  const shown = async () => {
    const texts = (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
    return texts.slice(texts.findIndex((one: string) => /^(Attività|Riassunto)/.test(one)))
  }
  expect(await shown()).toEqual(['Attività del passo', 'Riassunto non riuscito'])
  await set('in_progress', 'in_progress')
  expect(await shown()).toEqual(['Attività dei passi', 'Riassunto non riuscito', 'Step 1', 'Step 2'])
})

const widths = async (ui: any) =>
  (await ui.findAll({ type: 'Box' })).map((one: any) => one.props.width).filter((one: unknown) => typeof one === 'string')

test('without the summaries no model is asked, and the subagents stay', { options: { summaries: false } }, async ($, on) => {
  const { k, clock, set, spawn, end, call, ui } = await kit($, on, 'en')
  const all = async () => (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await call(undefined, 'x')
  await clock.advance(60_000)
  // Nothing to put beside the steps: they have the whole width.
  expect((await all()).at(-1)).toBe('< 1 min')
  expect(await widths(ui)).toEqual(['100%'])

  await spawn('a1', 'First')
  await call('a1', 'x')
  await clock.advance(60_000)
  expect((await all()).slice(8)).toEqual(['Subagents', '◐ First', '◐'])
  expect(await widths(ui)).toEqual(['50%', '50%', '100%'])

  // With more steps, only one that has some is named, and no model picks it.
  await set('in_progress', 'in_progress')
  await spawn('a2', 'Second')
  const two = await all()
  expect(two.slice(two.lastIndexOf('< 1 min') + 1)).toEqual(['Step 1', 'Subagents', '◐ First', '◐', 'Step 2', 'Subagents', '◐ Second', '◐'])
  await end('a1')
  await set('done', 'in_progress', 'in_progress')
  const three = await all()
  // All done, there is nothing beside the steps, as before.
  await set('done', 'done', 'done')
  expect(await widths(ui)).toEqual(['100%'])
  expect(three.slice(three.lastIndexOf('< 1 min') + 1)).toEqual(['Step 2', 'Subagents', '◐ Second', '◐'])
  expect(k.asked).toEqual([])
})

test('without the summaries a long goal stands as it was written', { options: { summaries: false } }, async ($, on) => {
  const condition = 'x'.repeat(61)
  on('session.info', () => ({ value: { transcriptPath: 't' } }) as never)
  on('fs.stat', () => ({ value: { size: 0 } }) as never)
  on('fs.read', () => ({ value: JSON.stringify({ attachment: { type: 'goal_status', met: false, condition } }) }) as never)
  const { k, clock, set, ui } = await kit($, on, 'en')
  await set('in_progress')
  await $.session.append({
    door: 'attachment',
    origin: { kind: 'engine' },
    uuid: 'u',
    message: { type: 'attachment', name: 'goal_status', role: 'user', content: [] },
  } as never)
  await clock.advance(5_000)
  expect(await ui.find({ type: 'Text', text: `◎ Goal: ${condition}` })).toBeDefined()
  expect(k.asked).toEqual([])
})

test('the model of the settings is asked; one refused is a summary failed', { options: { model: 'sonnet' } }, async ($, on) => {
  const { k, clock, set, call, ui } = await kit($, on, 'en')
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await call(undefined, 'x')
  await clock.advance(15_000)
  expect(k.how.map((one: any) => one.model)).toEqual(['sonnet'])
  expect(await ui.find({ type: 'Text', text: /^Summary failed$/ })).toBeUndefined()
  k.isRefused = true
  await call(undefined, 'x')
  await clock.advance(15_000)
  expect(await ui.find({ type: 'Text', text: /^Summary failed$/ })).toBeDefined()
})

test('without the subagents there is no column, and sending one off is an activity', { options: { subagents: false } }, async ($, on) => {
  const { k, clock, set, spawn, call, ui, column } = await kit($, on)
  await set('in_progress', 'in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  await call('a1', 'Theirs')
  await clock.advance(15_000)
  expect(k.asked).toEqual([])
  await $.tool.call({ tool: 'Agent', tool_use_id: 'x', description: 'Look into it', prompt: 'SECRET' } as never)
  k.mine = 'A: Voce uno'
  await clock.advance(15_000)
  expect(k.asked.length).toBe(1)
  expect(k.asked[0]?.endsWith('Since then:\n- Agent Look into it')).toBe(true)
  expect(await column()).toEqual(['Attività dei passi', 'Step 1', '◐ Voce uno', 'Step 2', 'Nessuna attività recente'])
})

// What the plugin finds when it is loaded again with other settings: a subagent at
// work, with its lines.
const seed = (on: any) =>
  on('state.get', { plugin: 'headway', key: 'agents' }, async (_: any, e: any, next: any) => {
    const got = await next(e)
    const one = { id: 'a1', title: 'First', step: 'Step 1', status: 'running', lines: ['Old line'] }

    return got.value?.value === undefined ? { value: { value: { shape: 'agents-1', value: [one] }, version: 0 } } : got
  })
for (const [options, drawn, asked] of [
  [{}, ['Activity of the step', 'No recent activity', 'Subagents', '◐ First', '◐', 'Old line'], 1],
  [{ subagents: false }, ['Activity of the step', 'Coming…'], 0],
  [{ summaries: false }, ['Subagents', '◐ First', '◐'], 0],
] as const) {
  test(`loaded again with ${JSON.stringify(options)}, a subagent at work`, { options }, async ($, on) => {
    seed(on)
    const { k, clock, set, call, ui } = await kit($, on, 'en')
    await set('in_progress')
    await ui.press({ key: 'toggle' })
    expect((await ui.findAll({ type: 'Text' })).map((one: any) => one.text).slice(8)).toEqual(drawn as never)
    await call('a1', 'x')
    await clock.advance(15_000)
    expect(k.asked.length).toBe(asked)
    // To the steps that follow it goes with nobody asked, if it is not shown.
    await set('done', 'in_progress', 'in_progress')
    await clock.settle()
    expect(k.asked.length).toBe(asked * 2)
  })
}

test('open from the start, until the button is pressed', { options: { open: true } }, async ($, on) => {
  const { k, clock, set, call, ui } = await kit($, on, 'en')
  const sign = async () => (await ui.find({ type: 'Svg' })).props.alt
  await set('in_progress')
  expect(await sign()).toBe('Hide the steps')
  await call(undefined, 'x')
  await clock.advance(15_000)
  expect(k.asked.length).toBe(1)
  await ui.press({ key: 'toggle' })
  expect(await sign()).toBe('Show the steps')
  await call(undefined, 'x')
  await clock.advance(15_000)
  expect(k.asked.length).toBe(1)
  await ui.press({ key: 'toggle' })
  expect(await sign()).toBe('Hide the steps')
})

for (const [language, spoken, label] of [
  ['auto', 'fr', 'Show the steps'],
  ['it', 'en', 'Mostra i passi'],
  ['en', 'it', 'Show the steps'],
] as const) {
  test(`labels in ${language} by the settings, whatever is spoken`, { options: { language } }, async ($, on) => {
    const { set, ui } = await kit($, on, spoken)
    await set('in_progress')
    expect((await ui.find({ type: 'Svg' }))?.props.alt).toBe(label)
  })
}

test('the rule goes to who has the tool, after what is there', async ($, on) => {
  const theirs = [{ id: 'intro', text: 'x', scope: 'shared' }, { id: 'last', text: 'y', scope: 'session' }]
  on('prompt.compose', () => ({ sections: theirs }) as never)
  const compose = async (...tools: string[]) => (await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: [], tools, outputStyle: null, traits: [] } as never)).sections
  expect(await compose('Bash')).toEqual(theirs as never)
  const mine = await compose('Bash', 'mcp__headway__set')
  expect(mine.slice(0, 2)).toEqual(theirs as never)
  expect(mine.slice(2).map(({ id, scope }) => [id, scope])).toEqual([['headway:rule', 'session']])
  expect(mine[2]?.text.includes('mcp__headway__set')).toBe(true)
})

test('its title is put in the language of the user, once', async ($, on) => {
  const { k, clock, set, spawn, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  k.title = '\n"Revisione del passo."\n'
  await spawn('a1', 'Review of the step')
  expect(k.named).toEqual(['Review of the step'])
  expect(k.into).toEqual(['Italian'])
  expect(await column()).toEqual([...HEAD, '◐ Revisione del passo'])
  // To another step, or called back, it goes with the title it has.
  await set('done', 'in_progress')
  await clock.settle()
  await spawn('a1', 'Review of the step', { resume: { agentId: 'a1' } })
  expect(k.named.length).toBe(1)
  expect((await column()).at(-1)).toBe('◐ Revisione del passo')
})

test('only its own title changes', async ($, on) => {
  const { k, set, spawn, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  k.title = '`second` rivisto'
  await spawn('a2', 'Review of `second`')
  expect((await column()).slice(-2)).toEqual(['◐ First', '◐ second rivisto'])
})

for (const [what, title] of [
  ['an empty title', '""'],
  ['nothing', ''],
  ['no answer', null],
] as const) {
  test(`with ${what} the title stays as it was given, until the next step`, async ($, on) => {
    const { k, clock, set, spawn, ui, column } = await kit($, on)
    await set('in_progress')
    await ui.press({ key: 'toggle' })
    k.title = title
    await spawn('a1', 'Review of the step')
    expect(k.named.length).toBe(1)
    expect((await column()).at(-1)).toBe('◐ Review of the step')
    k.title = 'Revisione'
    await set('done', 'in_progress')
    await clock.settle()
    expect((await column()).at(-1)).toBe('◐ Revisione')
  })
}

test('one started before the steps has its title looked at with them', async ($, on) => {
  const { k, clock, set, spawn, ui, column } = await kit($, on, 'pt-BR')
  k.title = 'Revisão'
  // Nor with a plan given up, though the language is known by then.
  await set()
  await spawn('a1', 'Review')
  expect(k.named).toEqual([])
  await set('in_progress')
  await clock.settle()
  await ui.press({ key: 'toggle' })
  expect([k.named, k.into]).toEqual([['Review'], ['Brazilian Portuguese']])
  expect((await ui.findAll({ type: 'Text' })).some((one: any) => one.text === '◐ Revisão')).toBe(true)
})

test('its step is asked for without waiting for its title', async ($, on) => {
  const { k, set, spawn } = await kit($, on)
  await set('in_progress', 'in_progress')
  k.wait = 20_000
  await spawn('a1', 'Review')
  expect([k.named.length, k.asked.length]).toEqual([1, 1])
})

test('a title that is not the words of the session is not looked at', async ($, on) => {
  const { k, set, spawn, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'SEC', { workflow: { agentIndex: 4 } })
  await spawn('a2', '')
  expect(k.named).toEqual([])
  expect((await column()).slice(-2)).toEqual(['◐ Agente 4', '◐ Explore'])
})

test('without a language said, no title is looked at, and the lines are in that of the work', async ($, on) => {
  const { k, clock, set, spawn, call, ui } = await kit($, on, '')
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'Review')
  const told = () => k.how.slice(-2).map(({ system }) => /(always|3 to 8 words,) in (.+)\.$/m.exec(system)?.[2]).sort()
  await call('a1', 'x')
  await call(undefined, 'x')
  await clock.advance(15_000)
  expect(k.named).toEqual([])
  expect(told()).toEqual(["the language of the steps' titles", "the language of the work's title"])
  await $.tool.call({ tool: 'mcp__headway__set', language: 'de', title: 'The work', checkpoints: steps('in_progress') } as never)
  await call('a1', 'x')
  await call(undefined, 'x')
  await clock.advance(15_000)
  expect(told()).toEqual(['German', 'German'])
})

for (const off of ['summaries', 'subagents']) {
  test(`without the ${off} no title is looked at`, { options: { [off]: false } }, async ($, on) => {
    const { k, set, spawn } = await kit($, on)
    await set('in_progress')
    await spawn('a1', 'Review')
    expect(k.named).toEqual([])
  })
}
