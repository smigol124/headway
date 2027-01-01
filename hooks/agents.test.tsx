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

// `settings` is what the person chose before, kept on the machine.
const kit = async ($: any, on: any, language = 'it', settings: object = {}) => {
  const clock = mock.clock(on)
  const kept: Record<string, any> = { settings }
  on('store.get', (_: any, e: any) => ({ value: kept[e.key] }) as never)
  on('store.set', (_: any, e: any) => {
    kept[e.key] = e.value

    return { value: undefined } as never
  })
  const k = { job: undefined as string | undefined, isRefused: false, step: 'B', theirs: '=', mine: '=' as string | null, wait: 0, asked: [] as string[], how: [] as any[], tell: undefined as string | undefined, looked: [] as string[], named: [] as string[], into: [] as (string | undefined)[], title: '' as string | null | ((text: string) => string | null), model: undefined as string | undefined, surfaces: ['vscode'] as string[] }
  on('session.surfaces', () => ({ value: k.surfaces }) as never)
  on('session.state', (_: any, e: any) => ({ status: e.status }))
  on('tool.call', () => ({ result: k.job === undefined ? '' : { stdout: '', backgroundTaskId: k.job } }) as never)
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('agent.spawn', (_: any, e: any) => ({ model: 'm', agentId: e.resume?.agentId ?? e.name }) as never)
  on('model.complete', async (_: any, e: any) => {
    const isLook = /tell the language each/.test(e.system)
    const isTitle = /put it in (.+)\.$/m.test(e.system)
    if (isLook) k.looked.push(e.prompt)
    else if (isTitle) {
      k.named.push(e.prompt)
      k.into.push(/put it in (.+)\.$/m.exec(e.system)?.[1])
    } else {
      k.asked.push(e.prompt)
      k.how.push(e)
    }
    if (k.isRefused) throw new Error('model not allowed')
    // Settled as it is asked: what comes later is what was asked then.
    const title = typeof k.title === 'function' ? k.title(e.prompt) : k.title
    if ((isLook || isTitle) && k.wait > 0) await clock.sleep(k.wait)
    // What starts with "Review" is English, the rest is the user's.
    if (isLook) {
      const spoken = /could be (.+), it is/.exec(e.system)?.[1]
      const text = k.tell ?? e.prompt.split('\n').map((one: string) => `${one[0]}: ${/^.: Review/.test(one) ? 'English' : spoken}`).join('\n')
      return { value: { isAnswered: true, text, usage: {}, model: k.model } } as never
    }
    if (isTitle) return { value: title === null ? { isAnswered: false, reason: 'api-error', status: 529 } : { isAnswered: true, text: title, usage: {} } } as never
    const text = /gives a task/.test(e.system) ? k.step : /helpers at work/.test(e.system) ? k.theirs : k.mine
    if (k.wait > 0) await clock.sleep(k.wait)

    return {
      value:
        text === null
          ? { isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded', model: `claude-${e.model}-5` }
          : { isAnswered: true, text, usage: {}, model: k.model ?? `claude-${e.model}-5` },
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
  const texts = async (from: any = ui) => {
    const all = await from.findAll({ type: 'Text' })
    return all.slice(all.findIndex((one: any) => one.text.startsWith('Attività')))
  }
  const column = async (from: any = ui) =>
    (await texts(from))
      .map((one: any) => one.text)
      .filter((one: string, at: number, all: string[]) => !/^[◐✓✕]$|· $/.test(one) && !/· $/.test(all[at - 1] ?? ''))
  return { k, kept, clock, set, spawn, end, call, ui, texts, column }
}

test('in another language the labels are English', async ($, on) => {
  const { k, clock, set, spawn, call, ui } = await kit($, on, 'en')
  const all = async () => (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
  const sign = async () => (await ui.findAll({ type: 'Svg' })).at(-1)!.props.alt
  await set('in_progress')
  expect(await sign()).toBe('Show the steps')
  await ui.press({ key: 'toggle' })
  expect(await sign()).toBe('Hide the steps')
  expect(await all()).toEqual(
    ['0/1', 'The work', 'Steps', 'Total < 1 min', '◐ Step 1', '◐', 'Step 1', '< 1 min', 'Activity of the step · Step 1', 'Activity of the step · ', 'Step 1', 'Coming…'],
  )
  await spawn('a1', 'SEC', { workflow: { agentIndex: 4 } })
  for (let at = 2; at <= 6; at++) await spawn(`a${at}`, `T${at}`)
  expect((await all()).slice(8)).toEqual(
    ['Activity of the step · Step 1', 'Activity of the step · ', 'Step 1', 'No recent activity', 'Subagents', '◐ Agent 4', '◐', '◐ T2', '◐', '◐ T3', '◐', '◐ T4', '◐', '◐ T5', '◐', '+ 1 more'],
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
  k.job = 's1'
  await call(undefined, '')
  expect((await all()).slice(-3)).toEqual(['◐ In the background: a command', '◐', 'In the background:'])
})

const HEAD = ['Attività del passo · Step 1', 'Nessuna attività recente', 'Subagenti']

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
  expect(await column()).toEqual(['Attività del passo · Step 1', '◐ Una cosa'])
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
  expect(await column()).toEqual(['Attività dei passi', 'Step 1', NONE, 'Step 2', NONE, 'Subagenti · Step 1', '◐ First'])
})

test('an answer in words leaves it to the last', async ($, on) => {
  const { k, set, spawn, ui, column } = await kit($, on)
  await set('in_progress', 'in_progress', 'in_progress')
  await ui.press({ key: 'toggle' })
  k.step = 'Because it is not clear'
  await spawn('a1', 'First')
  expect((await column()).slice(-2)).toEqual(['Subagenti · Step 3', '◐ First'])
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
  expect((await column()).slice(-2)).toEqual(['Subagenti · Step 3', '◐ First'])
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
  expect((await column()).slice(5)).toEqual(['Subagenti · Step 1', '◐ T1', '◐ T2', '◐ T3', '+ 2 altri'])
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

// The hole it left: side by side in a row for each step, the taller of the two had nothing under the other.
test('with more steps the subagents have a column from 120 cells on, and stand under their step below', async ($, on) => {
  const { k, set, spawn, ui, column } = await kit($, on)
  await set('in_progress', 'in_progress')
  await ui.press({ key: 'toggle' })
  k.step = 'A'
  await spawn('a1', 'First')
  await ui.unmount()
  const NONE = 'Nessuna attività recente'
  for (const [bodyColumns, wanted] of [
    [120, ['Step 1', NONE, 'Step 2', NONE, 'Subagenti · Step 1', '◐ First']],
    [119, ['Step 1', NONE, 'Subagenti', '◐ First', 'Step 2', NONE]],
  ] as const) {
    const one = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns }, surface: 'vscode' })
    expect(await column(one)).toEqual(['Attività dei passi', ...wanted])
    await one.unmount()
  }
})

test('colours, weights and one row each', async ($, on) => {
  const { k, clock, set, spawn, end, call, ui, texts } = await kit($, on)
  const looks = async () =>
    (await texts()).map(({ text, props }: any) =>
      [text, props.color, props.weight, props.dimColor && 'dim', props.wrap].filter(Boolean).join(' '),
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
    'Attività del passo · Step 1 truncate-end',
    'Attività del passo ·  dim',
    'Step 1 semibold',
    'Nessuna attività recente dim',
    'Subagenti dim',
    '◐ First truncate-end',
    '◐ claude',
    'Lettura dim truncate-end',
    '✕ Second truncate-end',
    '✕ subtle',
  ])
  expect((await ui.findAll({ type: 'Box' })).filter((box: any) => box.props.paddingLeft === 2).length).toBe(1)
  await set('in_progress', 'in_progress')
  expect((await looks()).filter((one: string) => /^Step/.test(one))).toEqual(['Step 1 semibold truncate-end', 'Step 2 semibold truncate-end', 'Step 1 semibold'])
  expect((await looks()).filter((one: string) => /^Subagenti/.test(one))).toEqual(['Subagenti · Step 1 truncate-end', 'Subagenti ·  dim'])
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

test('what is done has the tick of the steps that are, activity and subagents alike', async ($, on) => {
  const { k, clock, set, spawn, end, call, ui, texts } = await kit($, on)
  const ticks = async () => (await texts()).filter((one: any) => one.text === '✓').map((one: any) => one.props.color)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  k.mine = 'A: Prima cosa fatta\nA: Seconda cosa'
  await call(undefined, 'x')
  await clock.advance(15_000)
  // The last one is still being done.
  expect(await ticks()).toEqual(['success'])
  await spawn('a1', 'First')
  await end('a1')
  expect(await ticks()).toEqual(['success', 'success'])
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
  expect(await column()).toEqual(['Attività del passo · Step 2', ...HEAD.slice(1), '◐ First'])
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
  expect((await column()).slice(-2)).toEqual(['Subagenti · Step 4', '◐ First'])
})

test('one that nobody named does not show the start of its prompt', async ($, on) => {
  const { set, spawn, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  const prompt = 'The key is 123, use it'
  await spawn('a1', 'The key is 12', { prompt, workflow: { runId: 'wf_1', agentIndex: 4 } })
  // Told in one line, a prompt of more lines is still its own.
  await spawn('a2', 'The key is…', { prompt: 'The key\n  is 123, use it', tool_use_id: '' })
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
  expect(await shown()).toEqual(['Attività del passo · Step 1', 'Attività del passo · ', 'Step 1', 'Riassunto non riuscito'])
  await set('in_progress', 'in_progress')
  expect(await shown()).toEqual(['Attività dei passi', 'Riassunto non riuscito', 'Step 1', 'Step 2'])
})

const widths = async (ui: any) =>
  (await ui.findAll({ type: 'Box' })).map((one: any) => one.props.width).filter((one: unknown) => typeof one === 'string')

test('without the summaries no model is asked, and the subagents stay', async ($, on) => {
  const { k, clock, set, spawn, end, call, ui } = await kit($, on, 'en', { summaries: false })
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
  expect(three.slice(three.lastIndexOf('2 min') + 1)).toEqual(['Step 2', 'Subagents', '◐ Second', '◐'])
  expect(k.asked).toEqual([])
})

test('without the summaries a long goal stands as it was written', async ($, on) => {
  const condition = 'x'.repeat(61)
  on('session.info', () => ({ value: { transcriptPath: 't' } }) as never)
  on('fs.stat', () => ({ value: { size: 0 } }) as never)
  on('fs.read', () => ({ value: JSON.stringify({ attachment: { type: 'goal_status', met: false, condition } }) }) as never)
  const { k, clock, set, ui } = await kit($, on, 'en', { summaries: false })
  await set('in_progress')
  await $.session.append({
    door: 'attachment',
    origin: { kind: 'engine' },
    uuid: 'u',
    message: { type: 'attachment', name: 'goal_status', role: 'user', content: [] },
  } as never)
  await clock.advance(5_000)
  expect(await ui.find({ type: 'Text', text: `◎ /goal: ${condition}` })).toBeDefined()
  expect(k.asked).toEqual([])
})

test('what was chosen before holds from the start, with nothing drawn yet', async ($, on) => {
  const asked: string[] = []
  let read = 0
  const condition = 'All the tests of the monthly totals pass and the summary of December is the same as that of the bank'
  const clock = mock.clock(on)
  on('store.get', (_: any, e: any) => ({ value: e.key === 'settings' ? { summaries: false } : undefined }) as never)
  on('session.info', () => ({ value: { transcriptPath: 't', state: { status: 'idle' } } }) as never)
  on('fs.stat', () => ({ value: { size: 0 } }) as never)
  on('fs.read', () => {
    read++
    return { value: JSON.stringify({ attachment: { type: 'goal_status', met: false, condition } }) } as never
  })
  on('model.complete', (_: any, e: any) => {
    asked.push(e.system)
    return { value: { isAnswered: false, reason: 'refused' } } as never
  })
  on('session.surfaces', () => ({ value: ['vscode'] }) as never)
  on('tool.register', () => ({ value: undefined }) as never)
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }) as never)
  await $.session.start({ cwd: 'x', surface: 'vscode', isInteractive: true } as never)
  await $.session.append({
    door: 'attachment',
    origin: { kind: 'engine' },
    uuid: 'u',
    message: { type: 'attachment', name: 'goal_status', role: 'user', content: [] },
  } as never)
  await clock.advance(5_000)
  expect(read).toBe(1)
  expect(asked).toEqual([])
})

test('the model of the settings is asked; one refused is a summary failed', async ($, on) => {
  const { k, clock, set, call, ui } = await kit($, on, 'en', { model: 'sonnet' })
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

test('the settings say when the summaries did not go to the model chosen, or failed', async ($, on) => {
  const { k, clock, set, call, ui } = await kit($, on, 'it', { model: 'sonnet' })
  const told = async () => {
    const [one, ...more] = (await ui.findAll({ type: 'Text' })).filter(({ text }: any) => /ha usato|richiesta a/.test(text))
    expect(more).toEqual([])
    return one && [one.text, one.props.color]
  }
  const next = async () => {
    await call(undefined, 'x')
    await clock.advance(15_000)
  }
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await ui.press({ key: 'settings' })
  // An engine that does not tell which it was: nothing is said.
  expect(await told()).toBeUndefined()
  await next()
  expect(k.how.at(-1).model).toBe('sonnet')
  expect(await told()).toBeUndefined()
  // Chosen anew, the last request was still right.
  await ui.select({ key: 'setting model', value: 'opus' })
  expect(await told()).toBeUndefined()
  await next()
  expect(k.how.at(-1).model).toBe('opus')
  expect(await told()).toBeUndefined()
  k.model = 'claude-haiku-5'
  await next()
  expect(await told()).toEqual(["L'ultimo riassunto ha usato claude-haiku-5, non Ultimo Opus", 'warning'])
  k.mine = null
  await next()
  expect(await told()).toEqual(["L'ultima richiesta a Ultimo Opus non è riuscita: overloaded", 'warning'])
  k.isRefused = true
  await next()
  expect(await told()).toEqual(["L'ultima richiesta a Ultimo Opus non è riuscita: refused", 'warning'])
  // Without the summaries no model is asked: nothing is said of it.
  await ui.select({ key: 'setting summaries', value: 'false' })
  expect(await told()).toBeUndefined()
})

// Claude Code's own list of the models, as the machine has it: name, id, and whether it
// is one that cannot be chosen.
const catalogOf = (models: [string, string, true?][], families: string[]) =>
  JSON.stringify({
    catalog: {
      config: {
        models: models.map(([name, id, disabled]) => ({ name, id, disabled })),
        provider_alias_targets: Object.fromEntries(families.map(one => [one, {}])),
      },
    },
  })

test("the models to choose are those of Claude Code's own menu, as it is each time", async ($, on) => {
  const listed: string[] = []
  const files: Record<string, string | undefined> = {
    'old.json': catalogOf([['Opus 1', 'claude-opus-1']], ['opus']),
    'new.json': catalogOf([['Sonnet 7.1', 'claude-sonnet-7-1'], ['Saga 1', 'claude-saga-1'], ['Sonnet 7', 'claude-sonnet-7'], ['Haiku 2', 'claude-haiku-2', true]], ['saga', 'haiku', 'sonnet']),
  }
  on('session.info', () => ({ value: { transcriptPath: 'C:\\projects\\me\\.claude\\projects\\p\\s.jsonl' } }) as never)
  on('fs.list', (_: any, e: any) => {
    listed.push(e.path)

    return { value: ['old.json', 'new.json', 'newer.tmp'].map((name, at) => ({ name, kind: 'file', size: 1, mtimeMs: at, isLink: false })) } as never
  })
  on('fs.read', (_: any, e: any) => ({ value: files[e.path.split(/[\\/]/).at(-1)] }) as never)
  const { k, kept, clock, set, call, ui } = await kit($, on)
  const models = async () => {
    const { props } = (await ui.find({ key: 'setting model' })) as any

    return [props.options.find((one: any) => one.value === props.value).label, ...props.options.map((one: any) => one.label)]
  }
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  // Read only when it is needed.
  expect(listed).toEqual([])
  await ui.press({ key: 'settings' })
  expect(listed[0]?.replaceAll('\\', '/')).toBe('C:/projects/me/.claude/cache/model-catalog')
  expect(await models()).toEqual(['Ultimo Haiku', 'Ultimo Haiku', 'Ultimo Sonnet', 'Ultimo Saga', 'Sonnet 7.1', 'Saga 1', 'Sonnet 7'])
  await ui.select({ key: 'setting model', value: 'claude-sonnet-7' })
  expect(kept.settings.model).toBe('claude-sonnet-7')
  await call(undefined, 'x')
  await clock.advance(15_000)
  expect(k.how.at(-1).model).toBe('claude-sonnet-7')

  // A new one comes and the one chosen goes, while the plugin is the same.
  files['new.json'] = catalogOf([['Sonnet 8', 'claude-sonnet-8']], ['sonnet'])
  await ui.press({ key: 'settings' })
  await ui.press({ key: 'settings' })
  expect(await models()).toEqual(['claude-sonnet-7', 'Ultimo Sonnet', 'Sonnet 8', 'claude-sonnet-7'])

  // Nothing there that can be read: the names the engine follows by itself.
  for (const broken of [undefined, '{', '{"catalog":{}}']) {
    files['new.json'] = broken
    await ui.press({ key: 'settings' })
    await ui.press({ key: 'settings' })
    expect(await models()).toEqual(['claude-sonnet-7', 'Ultimo Haiku', 'Ultimo Sonnet', 'Ultimo Opus', 'Ultimo Fable', 'claude-sonnet-7'])
  }
})

test('a session with no transcript has the latest models, and no other folder is looked in', async ($, on) => {
  const listed: string[] = []
  on('session.info', () => ({ value: { transcriptPath: '' } }) as never)
  on('fs.list', (_: any, e: any) => {
    listed.push(e.path)

    return { value: [] } as never
  })
  const { set, ui } = await kit($, on, 'it', { open: true })
  await set('in_progress')
  await ui.press({ key: 'settings' })
  expect([((await ui.find({ key: 'setting model' })) as any).props.options.length, listed]).toEqual([4, []])
})

test('one version chosen is told from another that has its name in its own', async ($, on) => {
  const { k, kept, clock, set, call, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await ui.press({ key: 'settings' })
  const isTold = async (chosen: string, used: string) => {
    kept.settings = { model: chosen }
    k.model = used
    await set('in_progress')
    await call(undefined, 'x')
    await clock.advance(15_000)
    expect(k.how.at(-1).model).toBe(chosen)

    return (await ui.find({ type: 'Text', text: /ha usato/ })) !== undefined
  }
  for (const used of ['claude-sonnet-5', 'claude-sonnet-5-20260101', 'us.anthropic.claude-sonnet-5-v1:0']) expect([used, await isTold('claude-sonnet-5', used)]).toEqual([used, false])
  for (const used of ['claude-sonnet-5-6', 'claude-sonnet-5-6-20260101', 'claude-opus-5']) expect([used, await isTold('claude-sonnet-5', used)]).toEqual([used, true])
  expect(await isTold('claude-haiku-4-5-20251001', 'claude-haiku-4-5')).toBe(false)
  expect(await isTold('haiku', 'claude-haiku-5-5')).toBe(false)
  expect(await isTold('haiku', 'claude-sonnet-5-5')).toBe(true)
})

test('without the subagents there is no column, and sending one off is an activity', async ($, on) => {
  const { k, clock, set, spawn, call, ui, column } = await kit($, on, 'it', { subagents: false })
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
  [{}, ['Activity of the step · Step 1', 'Activity of the step · ', 'Step 1', 'No recent activity', 'Subagents', '◐ First', '◐', 'Old line'], 1],
  [{ subagents: false }, ['Activity of the step · Step 1', 'Activity of the step · ', 'Step 1', 'Coming…'], 0],
  [{ summaries: false }, ['Subagents', '◐ First', '◐'], 0],
] as const) {
  test(`loaded again with ${JSON.stringify(options)}, a subagent at work`, async ($, on) => {
    seed(on)
    const { k, clock, set, call, ui } = await kit($, on, 'en', options)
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

for (const open of [true, false]) {
  test(`how sessions start is settled as this one does (${open ? 'open' : 'closed'}): a later choice is for those to come`, async ($, on) => {
    on('tool.register', () => ({ value: undefined }) as never)
    on('session.start', (_: any, e: any) => ({ cwd: e.cwd }) as never)
    on('session.info', () => ({ value: { transcriptPath: 't', state: { status: 'idle' } } }) as never)
    const { kept, set, ui } = await kit($, on, 'en', { open })
    const start = () => $.session.start({ cwd: 'x', surface: 'vscode', isInteractive: true } as never)
    const sign = async () => (await ui.findAll({ type: 'Svg' })).at(-1)!.props.alt
    const was = open ? 'Hide the steps' : 'Show the steps'
    await start()
    await set('in_progress')
    expect(await sign()).toBe(was)
    kept.settings = { open: !open }
    await set('in_progress', 'pending')
    expect(await sign()).toBe(was)
    // Nor does loading the plugins again change it.
    await start()
    await set('in_progress')
    expect(await sign()).toBe(was)
  })
}

test('open from the start, until the button is pressed', async ($, on) => {
  const { k, clock, set, call, ui } = await kit($, on, 'en', { open: true })
  const sign = async () => (await ui.findAll({ type: 'Svg' })).at(-1)!.props.alt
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
  test(`labels in ${language} by the settings, whatever is spoken`, async ($, on) => {
    const { set, ui } = await kit($, on, spoken, { language })
    await set('in_progress')
    expect((await ui.findAll({ type: 'Svg' })).at(-1)?.props.alt).toBe(label)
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
  expect(mine[2]?.text).toMatch(/end your turn with steps unfinished.*need something from the user.*waiting: whom or what/)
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

test('with no answer the title stays as it was given, until the next step', async ($, on) => {
  const { k, clock, set, spawn, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  k.title = null
  await spawn('a1', 'Review of the step')
  expect(k.named.length).toBe(1)
  expect((await column()).at(-1)).toBe('◐ Review of the step')
  k.title = 'Revisione'
  await set('done', 'in_progress')
  await clock.settle()
  expect((await column()).at(-1)).toBe('◐ Revisione')
})

for (const [what, title] of [
  ['an empty title', '""'],
  ['nothing', ''],
  ['thinking aloud', 'This is in English.\nRevisione'],
] as const) {
  test(`with ${what} the title stays as it was given, for good`, async ($, on) => {
    const { k, clock, set, spawn, ui, column } = await kit($, on)
    await set('in_progress')
    await ui.press({ key: 'toggle' })
    k.title = title
    await spawn('a1', 'Review of the step')
    await set('done', 'in_progress')
    await clock.settle()
    expect(k.named.length).toBe(1)
    expect((await column()).at(-1)).toBe('◐ Review of the step')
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
  const { k, clock, set, spawn } = await kit($, on, 'it', { open: true })
  k.wait = 20_000
  await set('in_progress', 'in_progress')
  await spawn('a1', 'Review')
  // The titles of the steps are still being looked at.
  expect([k.looked.length, k.asked.length]).toEqual([1, 1])
  await clock.advance(20_000)
  expect(k.looked).toEqual(['A: The work\nB: Step 1\nC: Step 2', 'A: Review'])
})

test('a title that is not the words of the session is not looked at', async ($, on) => {
  const { k, set, spawn, ui, column } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'SEC', { workflow: { agentIndex: 4 } })
  await spawn('a2', '')
  expect(k.looked).toEqual(['A: The work', 'A: Step 1'])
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
  test(`without the ${off} no title is looked at`, async ($, on) => {
    const { k, set, spawn } = await kit($, on, 'it', { [off]: false })
    await set('in_progress')
    await spawn('a1', 'Review')
    expect(k.named).toEqual([])
  })
}

const say = ($: any, language: string, title: string, ...checkpoints: object[]) =>
  $.tool.call({ tool: 'mcp__headway__set', language, title, checkpoints } as never)

test('the titles and notes of the session are looked at too, each once', async ($, on) => {
  const { k, clock, spawn, ui } = await kit($, on)
  const shown = async () => (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
  await ui.press({ key: 'toggle' }).catch(() => {})
  k.title = 'Tradotto'
  const one = { title: 'Primo', status: 'done', note: 'Review done' }
  await say($, 'it', 'Review of all', one, { title: 'Review it', status: 'in_progress' }, { title: 'Terzo', status: 'pending' })
  await clock.settle()
  // Closed, the band shows the title of the work: the rest goes to nobody.
  expect([k.looked, k.named]).toEqual([['A: Review of all'], ['Review of all']])
  await ui.press({ key: 'toggle' })
  await clock.settle()
  expect(k.looked.slice(1)).toEqual(['A: Primo\nB: Review done\nC: Review it\nD: Terzo'])
  // One alone each time, and only those in another language.
  expect(k.named).toEqual(['Review of all', 'Review done', 'Review it'])
  const texts = await shown()
  for (const text of ['✓ Primo · Tradotto', '◐ Tradotto', '○ Terzo', 'Attività del passo · Tradotto']) {
    expect(texts.includes(text)).toBe(true)
  }
  expect(texts.some((text: string) => /Review/.test(text))).toBe(false)
  // Only what is new is looked at the next time.
  await say($, 'it', 'Review of all', one, { title: 'Review it', status: 'done', note: 'Nuova' }, { title: 'Terzo', status: 'in_progress' })
  await clock.settle()
  expect([k.looked.length, k.looked[2], k.named.length]).toEqual([3, 'A: Nuova', 3])
  // The work, the steps, and with more under way each one's title over its activity.
  await say($, 'it', 'Review of all', { title: 'Review it', status: 'in_progress' }, { title: 'Terzo', status: 'in_progress' })
  await clock.settle()
  expect((await shown()).filter((text: string) => /^(Review it|Tradotto|Terzo)$/.test(text))).toEqual(['Tradotto', 'Tradotto', 'Terzo', 'Tradotto', 'Terzo'])
  // And over its subagents, where they have a column of their own.
  k.step = 'A'
  await spawn('a1', 'Aiuto')
  expect((await shown()).filter((text: string) => /^Subagenti/.test(text))).toEqual(['Subagenti · Tradotto', 'Subagenti · '])
})

test('of the texts of the session, those that need no look have none', async ($, on) => {
  const { k, kept, clock, ui } = await kit($, on, 'it', { open: true })
  const looked = async (language: string, ...given: Parameters<typeof say> extends [any, string, ...infer Rest] ? Rest : never) => {
    k.looked = []
    await say($, language, ...given)
    await clock.settle()

    return k.looked
  }
  const step = { title: 'Review', status: 'in_progress' }
  // Without a language there is none to compare with; the same text counts once.
  expect(await looked('', 'Review', step)).toEqual([])
  expect(await looked('it', 'Review', step)).toEqual(['A: Review'])
  expect(await looked('it', 'Review', step)).toEqual([])
  // One letter each, up to L: the rest come after.
  const many = Array.from({ length: 12 }, (_, at) => ({ title: `Passo ${at}`, status: 'pending' }))
  expect((await looked('it', 'Lavoro', ...many)).map((one: string) => one.split('\n').length)).toEqual([12, 1])
  kept.settings = { summaries: false, open: true }
  await ui.press({ key: 'toggle' })
  await ui.press({ key: 'toggle' })
  expect(await looked('it', 'Altro', step)).toEqual([])
})

test('a text without an answer does not keep the others from theirs', async ($, on) => {
  const { k, clock, ui } = await kit($, on)
  k.title = text => (text === 'Review one' ? null : 'Tradotto')
  const steps = ['one', 'two'].map(which => ({ title: `Review ${which}`, status: 'in_progress' }))
  await say($, 'it', 'Lavoro', ...steps)
  await clock.settle()
  await ui.press({ key: 'toggle' })
  const shown = async () => (await ui.findAll({ type: 'Text' })).map((one: any) => one.text).filter((text: string) => /^◐ ./.test(text))
  expect(await shown()).toEqual(['◐ Review one', '◐ Tradotto'])
  // It is looked at again, alone.
  k.looked = []
  await say($, 'it', 'Lavoro', ...steps)
  await clock.settle()
  expect(k.looked).toEqual(['A: Review one'])
})

test('two calls close together have a text looked at once', async ($, on) => {
  const { k, clock } = await kit($, on, 'it', { open: true })
  k.wait = 5_000
  k.title = 'Tradotto'
  const step = { title: 'Review it', status: 'in_progress' }
  await say($, 'it', 'Lavoro', step)
  await clock.advance(1_000)
  await say($, 'it', 'Lavoro', step, { title: 'Dopo', status: 'pending' })
  await clock.advance(60_000)
  expect([k.looked, k.named]).toEqual([['A: Lavoro\nB: Review it', 'A: Dopo'], ['Review it']])
})

test('with "No" what was still to be asked is not', async ($, on) => {
  const { k, clock, ui } = await kit($, on, 'it', { open: true })
  k.wait = 5_000
  k.title = 'Tradotto'
  await say($, 'it', 'Lavoro', ...['one', 'two', 'three'].map(which => ({ title: `Review ${which}`, status: 'in_progress' })))
  await clock.advance(6_000)
  expect(k.named).toEqual(['Review one'])
  await ui.press({ key: 'settings' })
  await ui.select({ key: 'setting summaries', value: 'false' })
  await clock.advance(60_000)
  expect(k.named).toEqual(['Review one'])
})

test('where nothing is drawn, no model is asked', async ($, on) => {
  const condition = 'x'.repeat(61)
  on('session.info', () => ({ value: { transcriptPath: 't' } }) as never)
  on('fs.stat', () => ({ value: { size: 0 } }) as never)
  on('fs.read', () => ({ value: JSON.stringify({ attachment: { type: 'goal_status', met: false, condition } }) }) as never)
  const { k, clock, set, spawn, call } = await kit($, on, 'it', { open: true })
  const work = async () => {
    await set('in_progress', 'in_progress')
    await spawn('a1', 'Review')
    await call('a1', 'x')
    await call(undefined, 'x')
    await $.session.append({ door: 'attachment', origin: { kind: 'engine' }, uuid: 'u', message: { type: 'attachment', name: 'goal_status', role: 'user', content: [] } } as never)
    await clock.advance(20_000)
  }
  k.surfaces = []
  await work()
  expect([k.looked, k.asked]).toEqual([[], []])
  // The same with somebody there: the texts, the step of the subagent, the goal, the activity of both.
  k.surfaces = ['vscode']
  await work()
  expect([k.looked.length > 0, k.asked.length]).toEqual([true, 4])
})

test('a title that is also a name of the language it is written in is a title', async ($, on) => {
  const { clock, spawn, ui } = await kit($, on, 'it', { open: true, summaries: false })
  await say($, 'it', 'constructor', { title: 'toString', status: 'done', note: 'valueOf' }, { title: 'hasOwnProperty', status: 'in_progress' })
  await spawn('a1', 'toLocaleString')
  await clock.settle()
  const texts = (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
  for (const text of ['constructor', '✓ toString · valueOf', '◐ hasOwnProperty', '◐ toLocaleString']) expect([text, texts.includes(text)]).toEqual([text, true])
})

test('what is translated lasts with the conversation, whatever subagent starts', async ($, on) => {
  const lasts: unknown[] = []
  on('state.set', (_: any, e: any, next: any) => {
    if (e.key === 'words') lasts.push(e.lasts)

    return next(e)
  })
  const { clock, spawn } = await kit($, on, 'it', { open: true })
  await say($, 'it', 'Lavoro', { title: 'Passo', status: 'in_progress' })
  await clock.settle()
  await spawn('a1', 'SEC', { workflow: { agentIndex: 4 } })
  expect([lasts.length > 1, [...new Set(lasts)]]).toEqual([true, ['transcript']])
})

test('another language has all looked at again, and an answer for the one before is dropped', async ($, on) => {
  const { k, clock, ui } = await kit($, on)
  const shown = async () => (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
  const step = { title: 'Review it', status: 'in_progress' }
  k.title = 'Rivedi'
  await say($, 'it', 'Lavoro', step)
  await clock.settle()
  await ui.press({ key: 'toggle' })
  expect((await shown()).includes('◐ Rivedi')).toBe(true)
  k.title = 'Prüfen'
  await say($, 'de', 'Lavoro', step)
  await clock.settle()
  expect(k.into).toEqual(['Italian', 'German'])
  expect((await shown()).includes('◐ Prüfen')).toBe(true)
  // Slow to answer, it speaks a language that is no longer that of the session.
  k.wait = 1_000
  k.title = 'Revoir'
  await say($, 'fr', 'Lavoro', step)
  await clock.advance(1_500)
  k.title = null
  await say($, 'it', 'Lavoro', step)
  await clock.advance(5_000)
  expect((await shown()).includes('◐ Review it')).toBe(true)
})

test('the subagents at work are looked at again with the rest', async ($, on) => {
  const { k, clock, spawn, column } = await kit($, on, 'it', { open: true })
  k.title = 'Tradotto'
  const step = { title: 'Passo', status: 'in_progress' }
  await say($, 'it', 'Lavoro', step)
  await spawn('a1', 'Review by helper')
  expect((await column()).at(-1)).toBe('◐ Tradotto')
  await say($, 'it-IT', 'Lavoro', step)
  await clock.settle()
  expect((await column()).at(-1)).toBe('◐ Tradotto')
})

test('a language is also a part of its name', async ($, on) => {
  const { k, clock } = await kit($, on, 'it', { open: true })
  k.tell = 'A: Portuguese\nB: English'
  await say($, 'pt-BR', 'Trabalho', { title: 'Review', status: 'in_progress' })
  await clock.settle()
  k.tell = 'A: Swiss German'
  await say($, 'de', 'Arbeit', { title: 'Arbeit', status: 'in_progress' })
  await clock.settle()
  expect(k.named).toEqual(['Review'])
})

// In the order drawn, the texts that go on, and those cut to a row.
const wrapsOf = async (ui: any) => {
  const all = (await ui.findAll({ type: 'Text' })).filter((one: any) => one.props.wrap !== undefined)
  const of = (wrap: string) => all.filter((one: any) => one.props.wrap === wrap).map((one: any) => one.text)

  return { whole: of('wrap'), cut: of('truncate-end') }
}

test('long texts are cut, or in full while the band is open, as chosen', async ($, on) => {
  const { k, kept, clock, set, spawn, call, ui } = await kit($, on)
  await set('in_progress', 'pending')
  await ui.press({ key: 'toggle' })
  await spawn('a1', 'First')
  k.theirs = 'A: Lettura'
  k.mine = 'A: Scrittura'
  await call('a1', 'x')
  await call(undefined, 'x')
  await clock.advance(15_000)
  const all = ['The work', '◐ Step 1', '○ Step 2', 'Attività del passo · Step 1', '◐ Scrittura', '◐ First', 'Lettura']
  expect(await wrapsOf(ui)).toEqual({ whole: [], cut: all })
  await ui.press({ key: 'settings' })
  await ui.select({ key: 'setting wrap', value: 'true' })
  expect(kept.settings.wrap).toBe(true)
  await ui.press({ key: 'settings' })
  expect(await wrapsOf(ui)).toEqual({ whole: all, cut: [] })
  // Closed, the band stays of one row.
  await ui.press({ key: 'toggle' })
  expect(await wrapsOf(ui)).toEqual({ whole: [], cut: ['The work'] })
})

test('where the title has no room beside the bar, the open band gives it a line of its own', async ($, on) => {
  const { set, ui } = await kit($, on)
  await set('in_progress', 'pending')
  await ui.press({ key: 'toggle' })
  await ui.unmount()
  for (const [bodyColumns, isBeside] of [
    [51, false],
    [52, true],
  ] as const) {
    const one = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns }, surface: 'vscode' })
    const boxes = (await one.findAll({ type: 'Box' })).filter((box: any) => box.props.overflow === 'hidden')
    expect(boxes.length).toBe(isBeside ? 1 : 0)
    const titles = (await one.findAll({ type: 'Text' })).filter((text: any) => text.text === 'The work')
    expect(titles.length).toBe(1)
    // Closed, it stays in the one row there is, which has no gear to make room for.
    await one.press({ key: 'toggle' })
    expect((await one.findAll({ type: 'Box' })).filter((box: any) => box.props.overflow === 'hidden').map((box: any) => box.props.marginX)).toEqual([2])
    await one.press({ key: 'toggle' })
    await one.unmount()
  }
})

const choicesOf = async (ui: any) =>
  (await ui.findAll({ type: 'Select' })).map(({ props }: any) => [
    props.label,
    props.options.find((one: any) => one.value === props.value)?.label,
    props.options.length,
  ])

test('the settings are behind the gear, and one chosen is kept and in force at once', async ($, on) => {
  const { k, kept, clock, set, call, ui } = await kit($, on)
  await set('in_progress')
  const signs = async () => (await ui.findAll({ type: 'Svg' })).map((one: any) => one.props.alt)
  expect(await signs()).toEqual(['Mostra i passi'])
  await ui.press({ key: 'toggle' })
  expect(await signs()).toEqual(['Impostazioni', 'Nascondi i passi'])
  await ui.press({ key: 'settings' })
  expect(await signs()).toEqual(['Impostazioni', 'Nascondi i passi', 'Che cosa sono i riassunti'])
  await ui.select({ key: 'setting language', value: 'en' })
  expect(await signs()).toEqual(['Settings', 'Hide the steps', 'What the summaries are'])
  await ui.select({ key: 'setting language', value: 'auto' })
  await ui.press({ key: 'settings' })
  expect(await choicesOf(ui)).toEqual([])
  await ui.press({ key: 'settings' })
  expect(await choicesOf(ui)).toEqual([
    ['Testi lunghi', 'Troncati', 2],
    ['Nelle nuove sessioni', 'Chiusa', 2],
    ['Riassunti delle attività', 'Sì', 2],
    ['Modello dei riassunti', 'Ultimo Haiku', 4],
    ['Subagenti', 'Mostrati', 2],
    ['Lingua delle scritte', 'Automatica', 3],
  ])
  // Each one and its choices have their names, in both languages.
  for (const [language, names] of [
    ['it', ['Testi lunghi: Troncati, A capo', 'Nelle nuove sessioni: Chiusa, Aperta', 'Riassunti delle attività: Sì, No', 'Modello dei riassunti: Ultimo Haiku, Ultimo Sonnet, Ultimo Opus, Ultimo Fable', 'Subagenti: Mostrati, Nascosti', 'Lingua delle scritte: Automatica, English, Italiano']],
    ['en', ['Long texts: Cut to one row, In full', 'In new sessions: Closed, Open', 'Summaries of the activity: Yes, No', 'Model for the summaries: Latest Haiku, Latest Sonnet, Latest Opus, Latest Fable', 'Subagents: Shown, Hidden', 'Language of the labels: Automatic, English, Italiano']],
  ] as const) {
    await ui.select({ key: 'setting language', value: language })
    const all = await ui.findAll({ type: 'Select' })
    expect(all.map(({ props }: any) => `${props.label}: ${props.options.map((one: any) => one.label).join(', ')}`)).toEqual([...names])
  }
  expect((await choicesOf(ui)).at(-1)).toEqual(['Language of the labels', 'English', 3])
  await ui.select({ key: 'setting model', value: 'sonnet' })
  await call(undefined, 'x')
  await clock.advance(15_000)
  expect(k.how.map((one: any) => one.model)).toEqual(['sonnet'])
  await ui.select({ key: 'setting summaries', value: 'false' })
  // Without the summaries there is no model to choose.
  expect((await choicesOf(ui)).length).toBe(5)
  await call(undefined, 'x')
  await clock.advance(15_000)
  expect(k.asked.length).toBe(1)
  expect(kept.settings).toEqual({ wrap: false, open: false, summaries: false, model: 'sonnet', subagents: true, language: 'en' })
  await ui.press({ key: 'settings' })
  expect(await choicesOf(ui)).toEqual([])
  // Closed with the settings out, the band opens again on the steps.
  await ui.press({ key: 'settings' })
  await ui.press({ key: 'toggle' })
  await ui.press({ key: 'toggle' })
  expect(await choicesOf(ui)).toEqual([])
})

test('the settings stand in place of the steps, and tell what the summaries are when asked', async ($, on) => {
  const { set, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  const has = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  expect([await has(/^Passi$/), await has(/^Impostazioni$/)]).toEqual([true, false])
  await ui.press({ key: 'settings' })
  expect([await has(/^Passi$/), await has(/^Impostazioni$/)]).toEqual([false, true])
  expect(await has(/conta nei tuoi consumi/)).toBe(false)
  await ui.press({ key: 'explain' })
  expect([await has(/mai i comandi/), await has(/conta nei tuoi consumi/)]).toEqual([true, true])
  // What it costs stands out, and that alone.
  expect((await ui.findAll({ type: 'Text' })).filter((one: any) => one.props.weight === 'bold').map((one: any) => one.text)).toEqual(['Ogni richiesta conta nei tuoi consumi'])
  await ui.press({ key: 'explain' })
  expect(await has(/conta nei tuoi consumi/)).toBe(false)
  // Put away with the settings, by the gear or by closing the band.
  for (const key of ['settings', 'toggle']) {
    await ui.press({ key: 'explain' })
    await ui.press({ key })
    if (key === 'toggle') await ui.press({ key })
    expect([await has(/^Passi$/), await has(/^Impostazioni$/)]).toEqual([true, false])
    await ui.press({ key: 'settings' })
    expect(await has(/conta nei tuoi consumi/)).toBe(false)
  }
})

test('in the narrowest side bar the names of the settings stand over their menus', async ($, on) => {
  const { set, ui } = await kit($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  await ui.press({ key: 'settings' })
  await ui.unmount()
  for (const [bodyColumns, isApart, width] of [
    [24, true, 19],
    [25, false, 20],
    [100, false, 22],
  ] as const) {
    const one = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns }, surface: 'vscode' })
    expect((await choicesOf(one))[0]?.[0]).toBe(isApart ? undefined : 'Testi lunghi')
    expect((await one.find({ type: 'Text', text: /^Testi lunghi$/ })) !== undefined).toBe(isApart)
    expect((await one.findAll({ type: 'Box' })).filter((box: any) => box.props.width === width).length).toBe(6)
    await one.unmount()
  }
})

test('how new sessions start does not close the band it is chosen in', async ($, on) => {
  const { set, ui } = await kit($, on, 'en', { open: true })
  await set('in_progress')
  await ui.press({ key: 'settings' })
  await ui.select({ key: 'setting open', value: 'false' })
  expect((await choicesOf(ui))[1]).toEqual(['In new sessions', 'Closed', 2])
})

test('what is kept and is none of the choices is as if never chosen', async ($, on) => {
  const { kept, set, ui } = await kit($, on, 'en', { wrap: 'yes', model: 5, open: true, subagents: null, old: 1 })
  await set('in_progress')
  await ui.press({ key: 'settings' })
  expect((await choicesOf(ui)).map((one: any) => one[1])).toEqual(['Cut to one row', 'Open', 'Yes', 'Latest Haiku', 'Shown', 'Automatic'])
  kept.settings = { open: true, model: '' }
  await set('in_progress')
  expect((await choicesOf(ui))[3]?.[1]).toBe('Latest Haiku')
  // Another session's choice is seen as the band is next drawn, and not written over.
  kept.settings = { ...kept.settings, language: 'it' }
  await set('in_progress', 'pending')
  expect((await choicesOf(ui))[0]?.[0]).toBe('Testi lunghi')
  kept.settings = { ...kept.settings, language: 'auto', subagents: false }
  await ui.select({ key: 'setting wrap', value: 'true' })
  expect([kept.settings.subagents, kept.settings.wrap]).toEqual([false, true])
})

test('elsewhere than in VS Code the signs are the buttons themselves', async ($, on) => {
  const { set, ui } = await kit($, on, 'it', { open: true })
  await set('in_progress')
  await ui.unmount()
  const one = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await one.findAll({ type: 'Button' })).map(({ props }: any) => [props.key, props.label])).toEqual([['settings', '⚙'], ['toggle', '﹀']])
  // However narrow, a terminal keeps the title beside the bar: it has no parts of a cell.
  await one.unmount()
  const narrow = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 30 }, surface: 'terminal' })
  expect((await narrow.findAll({ type: 'Box' })).filter((box: any) => box.props.overflow === 'hidden').length).toBe(1)
})

// What the engine says is left to run, as it was seen to (2.1.358).
const behind = async ($: any, on: any, settings: object = {}) => {
  on('classic.Stop', () => ({}) as never)
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }) as never)
  const all = await kit($, on, 'it', settings)
  const rows = async () => (await all.column()).filter((one: string) => /sottofondo|altr/.test(one))
  const stop = async (...tasks: [id: string, description: string, type?: string, command?: string][]) => {
    await $.classic.Stop({
      stop_hook_active: false,
      background_tasks: tasks.map(([id, description, type = 'shell', command = 'SECRET']) => ({ id, type, status: 'running', description, command })),
    } as never)
    await all.clock.settle()
  }
  const hear = async (id: string, more = '<status>completed</status>', kind = 'task-notification') => {
    await $.prompt.submit({ text: `<task-notification>\n<task-id>${id}</task-id>\n${more}\n</task-notification>`, origin: { kind } } as never)
    await all.clock.settle()
  }
  return { ...all, rows, stop, hear }
}

test('what is left in the background is told until it ends', async ($, on) => {
  const { k, clock, set, call, ui, column, rows, stop, hear } = await behind($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  expect(await column()).toEqual(['Attività del passo · Step 1', 'In arrivo…'])

  // As soon as it is started, in the user's language, and once.
  k.title = 'Rivedere le pagine'
  k.job = 's1'
  await call(undefined, 'Review the\n pages')
  await call('a1', 'Of a subagent')
  k.job = undefined
  await call(undefined, 'In the foreground')
  await clock.settle()
  expect(await column()).toEqual(['Attività del passo · Step 1', '◐ In sottofondo: Rivedere le pagine', 'In sottofondo:'])
  k.job = 's1'
  await call(undefined, 'Review the pages')
  k.job = undefined
  expect(k.named).toEqual(['Review the pages'])
  expect(await rows()).toEqual(['◐ In sottofondo: Rivedere le pagine', 'In sottofondo:'])

  // Never the command, which the engine gives where there is no description.
  k.job = 's2'
  await call(undefined, undefined as never)
  k.job = undefined
  const NO_NAME = ['◐ In sottofondo: un comando', 'In sottofondo:']
  expect((await rows()).slice(2)).toEqual(NO_NAME)
  await stop(['s2', 'SECRET'], ['s11', 'Prove'], ['a1', 'Un subagente', 'subagent'], ['w1', 'Un flusso', 'workflow'], ['m1', 'Guardare i log', 'monitor'])
  const PROVE = ['◐ In sottofondo: Prove', 'In sottofondo:']
  const LOG = ['◐ In sottofondo: Guardare i log', 'In sottofondo:']
  expect(await rows()).toEqual([...NO_NAME, ...PROVE, ...LOG])
  expect(JSON.stringify([await column(), k.asked, k.looked, k.named])).not.toContain('SECRET')

  // One whose name starts as another's, one that only tells what it sees, a user who quotes it.
  await hear('s22')
  await hear('m1', '<event>a line</event>')
  await hear('s2', '<status>completed</status>', 'user')
  expect(await rows()).toEqual([...NO_NAME, ...PROVE, ...LOG])
  await hear('s2')
  expect(await rows()).toEqual([...PROVE, ...LOG])
  await $.tool.call({ tool: 'TaskStop', tool_use_id: 'x1', task_id: 'm1' } as never)
  expect(await rows()).toEqual(PROVE)
  await $.tool.call({ tool: 'TaskStop', tool_use_id: 'x2', shell_id: 's11' } as never)
  expect(await column()).toEqual(['Attività del passo · Step 1', 'In arrivo…'])
  // Nothing is on its way while the session waits.
  await $.session.state({ status: 'idle' } as never)
  expect(await column()).toEqual(['Attività del passo · Step 1', 'Nessuna attività recente'])
  await $.session.state({ status: 'busy' } as never)

  // The engine has the last word, and a step that ends takes nothing away.
  k.title = 'Guardare gli avvisi'
  await stop(['s3', 'Altre\n  prove'], ['s4', 'Review the notices'])
  const LEFT = ['◐ In sottofondo: Altre prove', 'In sottofondo:', '◐ In sottofondo: Guardare gli avvisi', 'In sottofondo:']
  expect(await rows()).toEqual(LEFT)
  await set('done', 'in_progress')
  expect(await rows()).toEqual(LEFT)
  await stop()
  expect(await rows()).toEqual([])
  await stop(['s3', 'Altre prove'])
  await set('done', 'done')
  expect(await rows()).toEqual([])
})

test('the background is told without the summaries too, three at most, in the room of the lines', async ($, on) => {
  const { k, clock, set, call, ui, column, rows, stop } = await behind($, on)
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  for (let at = 1; at <= 6; at++) {
    k.mine = `A: Riga ${at}`
    await call(undefined, 'x')
    await clock.advance(15_000)
  }
  const lines = async () => (await column()).filter((one: string) => /Riga/.test(one)).length
  expect(await lines()).toBe(5)
  await stop(['1', 'Uno'], ['2', 'Due'])
  expect([await lines(), await rows()]).toEqual([3, ['◐ In sottofondo: Uno', 'In sottofondo:', '◐ In sottofondo: Due', 'In sottofondo:']])
  await stop(['1', 'Uno'], ['2', 'Due'], ['3', 'Tre'], ['4', 'Quattro'], ['5', 'Cinque'])
  expect([await lines(), (await rows()).slice(4)]).toEqual([2, ['◐ In sottofondo: Tre', 'In sottofondo:', '+ 2 altri']])
})

test('without the summaries the background stands alone beside the steps', async ($, on) => {
  const { k, set, ui, stop } = await behind($, on, { summaries: false })
  await set('in_progress')
  await ui.press({ key: 'toggle' })
  const widths = async () => (await ui.findAll({ type: 'Box' })).map((one: any) => one.props.width).filter((one: unknown) => one === '50%' || one === '100%')
  const texts = async () => (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
  expect([await widths(), (await texts()).some((one: string) => /sottofondo/.test(one))]).toEqual([['100%'], false])
  await stop(['1', 'Review one'])
  expect(await widths()).toEqual(['50%', '50%'])
  expect((await texts()).slice(-3)).toEqual(['◐ In sottofondo: Review one', '◐', 'In sottofondo:'])
  expect((await texts()).some((one: string) => /Attività|recente|arrivo/.test(one))).toBe(false)
  expect([k.asked, k.looked, k.named]).toEqual([[], [], []])
})
