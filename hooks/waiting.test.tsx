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
const NOW = new Date(2027, 0, 5, 18, 0).getTime()

const kit = async ($: any, on: any, language = 'it') => {
  const clock = mock.clock(on, { now: NOW })
  const k = { sent: { isDelivered: true } as object, agents: [] as object[], job: undefined as string | undefined, looked: [] as string[] }
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('session.surfaces', () => ({ value: ['vscode'] }))
  on('session.state', (_: any, e: any) => ({ status: e.status }))
  on('session.send', () => k.sent)
  on('agent.list', () => ({ value: k.agents }))
  on('classic.Stop', () => ({}))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text, context: e.context }))
  on('tool.call', () => ({ result: k.job === undefined ? '' : { stdout: '', backgroundTaskId: k.job } }))
  // Whatever starts with "Review" is English, and has one translation.
  on('model.complete', (_: any, e: any) => {
    if (!/tell the language each/.test(e.system)) return { value: { isAnswered: true, text: 'Tradotto', usage: {} } }
    k.looked.push(e.prompt)
    const text = e.prompt.split('\n').map((one: string) => `${one[0]}: ${/^.: Review/.test(one) ? 'English' : language === 'en' ? 'English' : 'Italian'}`).join('\n')
    return { value: { isAnswered: true, text, usage: {} } }
  })
  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  const set = (statuses: string[], waiting?: unknown) =>
    $.tool.call({
      tool: 'mcp__headway__set',
      language,
      title: 'Il lavoro',
      checkpoints: statuses.map((status, at) => ({ title: `Passo ${at + 1}`, status })),
      ...(waiting === undefined ? {} : { waiting }),
    })
  const row = async () => (await ui.findAll({ type: 'Text', text: /^⏸/ }))[0]
  // What stands under the bar, without its sign; nothing when nothing does.
  const says = async () => (await row())?.text.replace(/^\S+ /, '')
  const state = (status: string, waitingFor?: string) =>
    $.session.state({ status, ...(waitingFor && { waitingFor }) })
  const stop = async (crons: object[] = [], tasks: object[] = []) => {
    await $.classic.Stop({ stop_hook_active: false, background_tasks: tasks, session_crons: crons })
    await state('idle')
  }
  const prompt = (more = {}) => $.prompt.submit({ text: 'x', ...more })
  const send = (to: string, more = {}) => $.session.send({ to, text: 'x', origin: { kind: 'model' }, ...more })
  return { k, clock, ui, set, row, says, state, stop, prompt, send }
}
const OPEN = ['done', 'in_progress', 'pending']

test('a question or a permission waits for the user, as the engine says', async ($, on) => {
  const { set, row, says, state } = await kit($, on)
  await set(OPEN)
  expect(await says()).toBeUndefined()
  for (const [waitingFor, words] of [
    ['input needed', 'Aspetta te: una risposta'],
    ['permission prompt', 'Aspetta te: un permesso'],
    ['sandbox request', 'Aspetta te: un permesso'],
    ['dialog open', 'Aspetta te: una risposta'],
  ] as const) {
    await state('waiting', waitingFor)
    expect(await says()).toBe(words)
    expect((await row())?.props.color).toBe('warning')
    await state('busy')
    expect(await says()).toBeUndefined()
  }
  // Even with nothing left to do, and whatever the session said it waits for.
  await set(['done'], { for: 'other', what: 'altro' })
  await state('waiting', 'permission prompt')
  expect(await says()).toBe('Aspetta te: un permesso')
})

test('a turn that ends with steps unfinished is for the user, one with none is not', async ($, on) => {
  const { set, row, says, stop } = await kit($, on)
  await set(OPEN)
  await stop()
  expect(await says()).toBe('Tocca a te')
  expect((await row())?.props.color).toBe('warning')
  await set(['done', 'done'])
  await stop()
  expect(await says()).toBeUndefined()
})

test('what the session says it waits for stands until that comes', async ($, on) => {
  const { set, row, says, state, stop, prompt } = await kit($, on)
  const user = { for: 'user', what: 'quale colore' }
  // It may ask and go on: this is said as it works, too.
  await set(OPEN, user)
  expect(await says()).toBe('Va avanti, e intanto ti chiede: quale colore')
  expect((await row())?.props.color).toBe('warning')
  await stop()
  expect(await says()).toBe('Aspetta te: quale colore')
  // A command is no answer, nor is what another session or the engine writes.
  await prompt({ command: { name: 'compact', args: '' } })
  await prompt({ isMeta: true })
  for (const kind of ['peer', 'task-notification']) await prompt({ origin: { kind } })
  expect(await says()).toBe('Aspetta te: quale colore')
  await prompt()
  expect(await says()).toBe('Tocca a te')

  // The others are told only at rest, and are not the user's.
  for (const [who, what, words, comes, stays] of [
    ['session', 'Invoices, il browser', "Aspetta un'altra sessione: Invoices, il browser", ['peer', 'peer-send-message'], ['task-notification', 'channel', undefined]],
    ['other', 'la fine delle prove', 'Aspetta: la fine delle prove', ['task-notification', 'scheduled-trigger', 'channel'], ['peer', undefined]],
  ] as const) {
    for (const kind of comes) {
      await set(OPEN, { for: who, what })
      expect(await says()).toBeUndefined()
      await stop()
      expect(await says()).toBe(words)
      expect((await row())?.props.color).toBeUndefined()
      expect((await row())?.props.dimColor).toBe(true)
      for (const other of stays) await prompt(other && { origin: { kind: other } })
      expect(await says()).toBe(words)
      await prompt({ origin: { kind } })
      expect(await says()).toBe('Tocca a te')
    }
  }

  // Each call replaces it, and it goes with the steps.
  await set(OPEN, user)
  await set(OPEN)
  await stop()
  expect(await says()).toBe('Tocca a te')
  await set([], user)
  await state('idle')
  expect(await says()).toBeUndefined()
  // What is all done may still wait for somebody.
  await set(['done'], user)
  await stop()
  expect(await says()).toBe('Aspetta te: quale colore')
  await set(['done'], { for: 'session', what: 'Invoices' })
  await stop()
  expect(await says()).toBe("Aspetta un'altra sessione: Invoices")
})

test('an answer to its question is one', async ($, on) => {
  const { set, says, stop } = await kit($, on)
  await set(OPEN, { for: 'user', what: 'quale colore' })
  await $.tool.call({ tool: 'Bash', command: 'x' } as never)
  expect(await says()).toBe('Va avanti, e intanto ti chiede: quale colore')
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] } as never)
  expect(await says()).toBeUndefined()
  await stop()
  expect(await says()).toBe('Tocca a te')
})

test('a wait it cannot read is refused, and leaves what is on show', async ($, on) => {
  const { set, says, stop } = await kit($, on)
  await set(OPEN, { for: 'user', what: 'quale colore' })
  for (const wrong of [{ for: 'nobody', what: 'x' }, { for: 'user' }, { for: 'user', what: ' ' }, 'x', { what: 'x' }]) {
    const said = await set(['done'], wrong)
    expect(said.deny).toMatch(/user, session or other/)
  }
  await stop()
  expect(await says()).toBe('Aspetta te: quale colore')
  // A line break would make two rows of one.
  await set(OPEN, { for: 'user', what: 'uno\ndue' })
  expect(await says()).toMatch(/uno due$/)
})

test('a wake-up it has booked is told, with its time when it is one of today', async ($, on) => {
  const { set, row, says, stop } = await kit($, on)
  const at = (schedule: string, recurring = false) => ({ id: schedule, schedule, recurring, prompt: 'x' })
  for (const [crons, words] of [
    [[at('5 19 5 1 *')], 'Riprende da sola alle 19:05'],
    [[at('30 21 5 1 *'), at('5 9 5 1 *')], 'Riprende da sola alle 09:05'],
    [[at('5 19 6 1 *')], 'Riprende da sola'],
    [[at('5 19 5 2 *')], 'Riprende da sola'],
    [[at('5 19 5 1 *', true)], 'Riprende da sola'],
    [[at('*/5 * * * *', true)], 'Riprende da sola'],
    [[], 'Tocca a te'],
  ] as const) {
    await set(OPEN)
    await stop([...crons])
    expect(await says()).toBe(words)
    expect((await row())?.props.dimColor).toBe(crons.length > 0)
  }
  // What the session says comes first; with nothing left to do, nothing is waited for.
  await set(OPEN, { for: 'user', what: 'quale colore' })
  await stop([at('5 19 5 1 *')])
  expect(await says()).toBe('Aspetta te: quale colore')
  await set(['done'])
  await stop([at('5 19 5 1 *')])
  expect(await says()).toBeUndefined()
})

test('a command left to run may be waited for, or not: both are told', async ($, on) => {
  const { set, row, says, stop } = await kit($, on)
  const task = (id: string, description: string, command = 'c') => ({ id, type: 'shell', status: 'running', description, command })
  await set(OPEN)
  await stop([], [task('b1', 'Le prove')])
  expect(await says()).toBe('Tocca a te, oppure aspetta: Le prove')
  expect((await row())?.props.color).toBe('warning')
  await set(OPEN)
  await stop([], [task('b1', 'Le prove'), task('b2', 'sleep 9', 'sleep 9')])
  expect(await says()).toBe('Tocca a te, oppure aspetta: Le prove, un comando')
})

test('one that wrote to another session may wait for it, until its next turn', async ($, on) => {
  const { k, set, says, state, stop, send } = await kit($, on)
  for (const [to, words] of [
    ['Invoices', 'Tocca a te, oppure aspetta: Invoices'],
    ['Invoices [a1b2c3]', 'Tocca a te, oppure aspetta: Invoices'],
    ['uds:/tmp/x', "Tocca a te, oppure aspetta: un'altra sessione"],
  ] as const) {
    await set(OPEN)
    await send(to)
    // A question on the way does not make it forget.
    await state('waiting', 'permission prompt')
    await state('busy')
    await stop()
    expect(await says()).toBe(words)
    await state('busy')
    await stop()
    expect(await says()).toBe('Tocca a te')
  }
  k.agents = [{ id: 'a1', name: 'finder' }]
  await state('busy')
  await send('a1')
  await send('finder')
  await send('Invoices', { agentId: 'a1' })
  await send('Invoices', { origin: { kind: 'plugin', name: 'p' } })
  k.sent = { isDelivered: false, reason: 'gone' }
  await send('Invoices')
  await stop()
  expect(await says()).toBe('Tocca a te')
})

test('what is waited for is in the language of the user, with the band closed too', async ($, on) => {
  const { k, clock, set, says, stop } = await kit($, on)
  await set(OPEN, { for: 'user', what: 'Review the pictures' })
  await clock.settle()
  await stop()
  expect(await says()).toBe('Aspetta te: Tradotto')
  expect(k.looked.join('\n')).toMatch(/Review the pictures/)
  expect(k.looked.join('\n')).not.toMatch(/Passo/)
})

test('in another language the waits are English', async ($, on) => {
  const { set, says, state, stop, send } = await kit($, on, 'en')
  await set(OPEN, { for: 'session', what: 'the lab' })
  await stop()
  expect(await says()).toBe('Waits for another session: the lab')
  await state('waiting', 'permission prompt')
  expect(await says()).toBe('Waits for you: a permission')
  await state('waiting', 'input needed')
  expect(await says()).toBe('Waits for you: an answer')
  await set(OPEN, { for: 'user', what: 'which months' })
  expect(await says()).toBe('Goes on, and asks you: which months')
  await stop()
  expect(await says()).toBe('Waits for you: which months')
  await set(OPEN, { for: 'other', what: 'the tests' })
  await stop()
  expect(await says()).toBe('Waits for: the tests')
  await set(OPEN)
  await stop()
  expect(await says()).toBe('Your turn')
  await set(OPEN)
  await send('uds:/tmp/x')
  await stop()
  expect(await says()).toBe('Your turn, or it waits for: another session')
  const at = (schedule: string) => ({ id: 'c1', schedule, recurring: false, prompt: 'x' })
  await set(OPEN)
  await stop([at('5 19 5 1 *')])
  expect(await says()).toBe('Goes on by itself at 19:05')
  await set(OPEN)
  await stop([at('5 19 6 1 *')])
  expect(await says()).toBe('Goes on by itself')
})

test('the steps under way are the first of the open band, then those to do, then the last done', async ($, on) => {
  const { ui, set } = await kit($, on)
  await set(['done', 'done', 'pending', 'in_progress', 'pending', 'in_progress'])
  await ui.press({ key: 'toggle' })
  const list = async () =>
    (await ui.findAll({ type: 'Text', text: /^[◐○✓] Passo \d$/ })).map(({ text }: any) => text.replace('Passo ', ''))
  expect(await list()).toEqual(['◐ 4', '◐ 6', '○ 3', '○ 5', '✓ 2', '✓ 1'])
  await set(['done', 'pending', 'pending'])
  expect(await list()).toEqual(['○ 2', '○ 3', '✓ 1'])
})
