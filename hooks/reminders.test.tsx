import { expect, mock, test } from 'claude-code/testing'

const ROWS = [{ role: 'user', text: 'x', toolUses: [] }]

const kit = async ($: any, on: any) => {
  mock.clock(on)
  const rows: any[] = []
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('session.surfaces', () => ({ value: ['vscode'] }))
  on('model.complete', () => ({ value: { isAnswered: false, reason: 'refused' } }))
  on('tool.call', () => ({ result: '' }))
  // What entered, as the engine tells it.
  on('prompt.submit', (_: any, e: any) => ({ text: e.text, context: e.context }))
  on('session.compact', (_: any, e: any) =>
    e.instructions === 'skip' ? { skip: 'no' } : { messages: e.messages },
  )
  on('session.append', (_: any, e: any, next: any) => {
    rows.push(e)
    return next(e)
  })
  const set = (...statuses: string[]) =>
    $.tool.call({
      tool: 'mcp__headway__set',
      language: 'it',
      title: 'Il lavoro',
      checkpoints: statuses.map((status, at) => ({ title: `Passo ${at + 1}`, status })),
    })
  const write = async (more = {}) =>
    ((await $.prompt.submit({ text: 'aggiungi un audit', ...more })) as any).context ?? []
  const compact = async (more = {}) => {
    rows.length = 0
    await $.session.compact({ trigger: 'auto', messages: ROWS, ...more })
    return rows.map(one => one.message.content[0].text)
  }
  return { set, write, compact }
}

test('what the user writes goes with a word on the bar, while steps are unfinished', async ($, on) => {
  const { set, write } = await kit($, on)
  expect(await write()).toEqual([])
  await set('done', 'in_progress', 'pending')
  const [said, ...more] = await write()
  expect(more).toEqual([])
  expect(said).toMatch(/call mcp__headway__set now.*word for word.*other work.*anew/)
  // During a turn as at the start of one, and after what another plugin has put there.
  expect((await write({ turnId: 't' })).length).toBe(1)
  expect(await write({ context: ['c'] })).toEqual(['c', said])
  await set('done', 'pending')
  expect((await write()).length).toBe(1)
  // With nothing to say, what the user wrote goes on as it came.
  await set('done', 'done')
  expect(await write({ context: ['c'] })).toEqual(['c'])
})

test('nothing goes with a command, nor with what the user did not write', async ($, on) => {
  const { set, write } = await kit($, on)
  await set('in_progress', 'pending')
  expect((await write()).length).toBe(1)
  expect(await write({ command: { name: 'compact', args: '' } })).toEqual([])
  expect(await write({ isMeta: true })).toEqual([])
  for (const kind of ['task-notification', 'peer', 'plugin'])
    expect(await write({ origin: { kind } })).toEqual([])
})

test('after a compaction the session has its steps again, word for word', async ($, on) => {
  const { set, compact } = await kit($, on)
  expect(await compact()).toEqual([])
  await set('done', 'in_progress', 'pending')
  const [said, ...more] = await compact()
  expect(more).toEqual([])
  expect(said.split('\n').slice(1)).toEqual([
    'Work: Il lavoro',
    '- done: Passo 1',
    '- in_progress: Passo 2',
    '- pending: Passo 3',
  ])
  expect((await compact({ trigger: 'manual' })).length).toBe(1)
  // Made ahead of time, a subagent's, or one that was not made.
  expect(await compact({ trigger: 'precompute' })).toEqual([])
  expect(await compact({ agentId: 'a1' })).toEqual([])
  expect(await compact({ instructions: 'skip' })).toEqual([])
  await set('done', 'done')
  expect(await compact()).toEqual([])
})
