import { extractAgentChoices } from '../src/integrations/agentChoices'
import test from 'node:test'
import assert from 'node:assert/strict'
import { agentSystemPrompt, parseAgentReply, proposeAgent } from '../src/integrations/ai'
import { Snapshot } from '../src/integrations/contracts'
import worker from '../worker/index'
const date = '2026-09-17T00:00:00.000Z'
const snapshot: Snapshot = { version: 1, semesterStartDate: date, events: [], eventChains: [], eventTypes: [{ id: 'course', name: '课程', emoji: '📚', category: 'course', color: '#123456' }], groups: [{ id: 'default', name: '默认事件组', emoji: '📁', eventIds: [], eventChainIds: [], createdAt: date, updatedAt: date }], groupOrder: ['default'], activeGroupId: 'default' }
const action = { op: 'create_event', event: { name: '实验', startTime: date, endTime: '2026-09-17T01:00:00.000Z', chainId: '', typeId: 'course', properties: {}, reminders: [], priority: 0, isHighlight: false } }
test('queries, clarification and import cannot mutate the archive; edit cannot ask and execute together', () => {
  for (const intent of ['query', 'clarify', 'import']) {
    assert.equal(parseAgentReply({ intent, message: '回复', actions: [] }, snapshot).actions.length, 0)
    assert.throws(() => parseAgentReply({ intent, message: '回复', actions: [action] }, snapshot))
  }
  assert.throws(() => parseAgentReply({ intent: 'edit', message: '修改', question: '哪一天？', actions: [action] }, snapshot))
  assert.throws(() => parseAgentReply({ intent: 'query', message: '找到事件', eventIds: ['invented'] }, snapshot))
  assert.ok(agentSystemPrompt().includes('先按合理范围给出结果'))
  assert.ok(agentSystemPrompt().includes('不能猜测并先执行'))
})
for (const provider of ['openai', 'anthropic', 'gemini'] as const) test(`Agent ${provider} preserves replies and follow-up questions`, async t => {
  const reply = { intent: 'query', message: '没有找到明天的课程。', question: '要查看本周吗？', actions: [], eventIds: [] }
  t.mock.method(globalThis, 'fetch', async () => {
    const raw = JSON.stringify(reply)
    return new Response(JSON.stringify(provider === 'anthropic' ? { content: [{ type: 'text', text: raw }] } : provider === 'gemini' ? { candidates: [{ content: { parts: [{ text: raw }] } }] } : { choices: [{ message: { content: raw } }] }))
  })
  assert.deepEqual(await proposeAgent({ provider, baseUrl: 'https://example.com/v1', model: 'test', apiKey: 'synthetic' }, '有什么课', snapshot), reply)
})
for (const model of ['gpt-6.1-terra', 'gpt-6.2-sol']) {
  for (const reasoningEffort of [undefined, 'medium', 'high'] as const) {
    test(`OpenAI ${model} / ${reasoningEffort ?? 'default'} uses Responses and reads the assistant message`, async t => {
      t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body))
        assert.equal(url, 'https://api.openai.com/v1/responses')
        assert.equal(body.model, model)
        assert.deepEqual(body.reasoning, { effort: reasoningEffort ?? 'medium' })
        assert.equal(body.store, false)
        assert.ok(!('temperature' in body) && !('reasoning_effort' in body))
        assert.match(body.instructions, /TimeScheduler/)
        const [text, image, pdf] = body.input[0].content
        assert.equal(JSON.parse(text.text).instruction, '查课表')
        assert.equal(image.type, 'input_image')
        assert.equal(image.image_url, 'data:image/png;base64,aGVsbG8=')
        assert.equal(pdf.type, 'input_file')
        assert.equal(pdf.file_data, 'data:application/pdf;base64,JVBERi0xLjc=')
        return Response.json({ output: [
          { type: 'reasoning', summary: [] },
          { type: 'message', role: 'assistant', phase: 'commentary', content: [{ type: 'output_text', text: '正在查课表' }] },
          { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify({ intent: 'query', message: '已查询' }) }] },
        ] })
      })
      const reply = await proposeAgent({ provider: 'openai', baseUrl: 'https://api.openai.com/v1/', model, reasoningEffort, apiKey: 'mock' }, '查课表', snapshot, {
        attachments: [
          { kind: 'image', name: '课表.png', mimeType: 'image/png', data: 'aGVsbG8=' },
          { kind: 'pdf', name: '课程.pdf', mimeType: 'application/pdf', data: 'JVBERi0xLjc=' },
        ],
      })
      assert.equal(reply.message, '已查询')
    })
  }
}

test('compatible chat endpoints receive effort only on supported models', async t => {
  const requests: any[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://example.com/v1/chat/completions')
    requests.push(JSON.parse(String(init.body)))
    return Response.json({ choices: [{ message: { content: JSON.stringify({ intent: 'query', message: 'ok' }) } }] })
  })
  for (const model of ['gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-4.1-mini', 'deepseek-chat', 'my-custom-model']) {
    await proposeAgent({ provider: 'openai', baseUrl: 'https://example.com/v1', model, reasoningEffort: 'high', apiKey: 'mock' }, '查课表', snapshot)
  }
  assert.deepEqual(requests.map(r => r.reasoning_effort), ['high', 'high', undefined, undefined, undefined])
  assert.deepEqual(requests.map(r => r.temperature), [undefined, undefined, 0.2, 0.2, 0.2])
})

test('hosted Agent preserves clarification without requiring a nonempty action list', async t => {
  const reply = { intent: 'clarify', message: '实验安排在哪一天、几点？', actions: [], eventIds: [] }
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] })))
  const request = new Request('https://relay.example/ai/propose', { method: 'POST', headers: { Origin: 'https://planner.example', 'Content-Type': 'application/json', Authorization: 'Bearer synthetic' }, body: JSON.stringify({ mode: 'agent', preset: 'deepseek', instruction: '添加实验', snapshot }) })
  const result = await worker.fetch(request, { APP_URL: 'https://planner.example/', AUTH_STATE_SECRET: '' })
  assert.equal(result.status, 200); assert.deepEqual(await result.json(), reply)
})

for (const provider of ['openai', 'anthropic', 'gemini'] as const) test(`Agent ${provider} sends text, image and PDF attachments in provider format`, async t => {
  const attachments = [
    { kind: 'text' as const, name: '安排.txt', text: '星期一 19:00 实验' },
    { kind: 'image' as const, name: '课表.png', mimeType: 'image/png' as const, data: 'aGVsbG8=' },
    { kind: 'pdf' as const, name: '课程.pdf', mimeType: 'application/pdf' as const, data: 'JVBERi0xLjc=' },
  ]
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    const parts = provider === 'gemini' ? body.contents[0].parts : body.messages.at(-1).content
    assert.equal(parts.length, 3)
    assert.equal(JSON.parse(parts[0].text).attachments[0].text, attachments[0].text)
    if (provider === 'openai') {
      assert.equal(parts[1].image_url.url, 'data:image/png;base64,aGVsbG8=')
      assert.equal(parts[2].file.filename, '课程.pdf')
      assert.equal(parts[2].file.file_data, 'data:application/pdf;base64,JVBERi0xLjc=')
    } else if (provider === 'anthropic') {
      assert.equal(parts[1].type, 'image'); assert.equal(parts[2].type, 'document')
      assert.equal(parts[2].source.media_type, 'application/pdf')
    } else {
      assert.equal(parts[1].inline_data.mime_type, 'image/png')
      assert.equal(parts[2].inline_data.data, 'JVBERi0xLjc=')
    }
    const raw = JSON.stringify({ intent: 'query', message: '已读取附件' })
    return new Response(JSON.stringify(provider === 'anthropic' ? { content: [{ type: 'text', text: raw }] } : provider === 'gemini' ? { candidates: [{ content: { parts: [{ text: raw }] } }] } : { choices: [{ message: { content: raw } }] }))
  })
  assert.equal((await proposeAgent({ provider, baseUrl: 'https://example.com/v1', model: 'test', apiKey: 'synthetic' }, '读取附件', snapshot, { attachments })).message, '已读取附件')
})

test('relay forwards validated attachments and rejects invalid attachment types before contacting provider', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    calls++
    const body = JSON.parse(String(init?.body))
    assert.equal(JSON.parse(body.messages[1].content).attachments[0].text, '周一晚实验课')
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ intent: 'query', message: '附件摘要' }) } }] }))
  })
  const send = (attachments: unknown) => worker.fetch(new Request('https://relay.example/ai/propose', { method: 'POST', headers: { Origin: 'https://planner.example', 'Content-Type': 'application/json', Authorization: 'Bearer synthetic' }, body: JSON.stringify({ mode: 'agent', preset: 'deepseek', instruction: '读取附件', snapshot, attachments }) }), { APP_URL: 'https://planner.example/', AUTH_STATE_SECRET: '' })
  assert.equal((await send([{ kind: 'text', name: '任务.txt', text: '周一晚实验课' }])).status, 200)
  assert.equal((await send([{ kind: 'image', name: '图片.svg', mimeType: 'image/svg+xml', data: 'aGVsbG8=' }])).status, 400)
  assert.equal(calls, 1)
})


test('structured clarification choices survive validation and cannot accompany an edit', () => {
  const choices = ['事件链1中的事件12', '计算机图形学', '其他课程']
  assert.deepEqual(parseAgentReply({ intent: 'clarify', message: '请选择课程', question: '你指哪一项？', choices }, snapshot).choices, choices)
  assert.throws(() => parseAgentReply({ intent: 'edit', message: '修改', choices, actions: [action] }, snapshot))
})


test('numbered clarification text becomes options without converting ordinary lists', () => {
  assert.deepEqual(extractAgentChoices('你指的是哪一项？①事件12；②计算机图形学；③其他。'), { text: '你指的是哪一项？', choices: ['事件12', '计算机图形学', '其他'] })
  assert.deepEqual(extractAgentChoices('请选择：\n1. 课程A\n2. 课程B').choices, ['课程A', '课程B'])
  assert.equal(extractAgentChoices('课程列表\n1. 课程A\n2. 课程B').choices.length, 0)
})


for (const provider of ['openai', 'anthropic', 'gemini'] as const) test(`Agent ${provider} receives refreshed local time in system context on each request`, async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-09-28T15:59:59Z') })
  const times: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    const system = provider === 'anthropic' ? body.system : provider === 'gemini' ? body.systemInstruction.parts[0].text : body.messages[0].content
    const data = JSON.parse(provider === 'gemini' ? body.contents[0].parts[0].text : body.messages.at(-1).content)
    assert.ok(system.includes(data.currentTime.localTime))
    assert.ok(system.includes('无需联网或向用户追问'))
    assert.equal(data.currentTime.timeZone, 'Asia/Shanghai')
    times.push(data.currentTime.localTime)
    const raw = JSON.stringify({ intent: 'query', message: '当前时间' })
    return new Response(JSON.stringify(provider === 'anthropic' ? { content: [{ type: 'text', text: raw }] } : provider === 'gemini' ? { candidates: [{ content: { parts: [{ text: raw }] } }] } : { choices: [{ message: { content: raw } }] }))
  })
  const config = { provider, baseUrl: 'https://example.com/v1', model: 'test', apiKey: 'synthetic' }
  await proposeAgent(config, '现在几点', snapshot, { timeZone: 'Asia/Shanghai' })
  t.mock.timers.tick(2000)
  await proposeAgent(config, '今天是几号', snapshot, { timeZone: 'Asia/Shanghai' })
  assert.deepEqual(times, ['2026-09-28T23:59:59+08:00', '2026-09-29T00:00:01+08:00'])
})

test('relay preserves the browser timezone and rejects invalid zones before contacting a provider', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-09-28T16:00:00Z') })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    calls++
    const body = JSON.parse(String(init?.body)), data = JSON.parse(body.messages[1].content)
    assert.equal(data.currentTime.timeZone, 'America/Los_Angeles')
    assert.equal(data.currentTime.localTime, '2026-09-28T09:00:00-07:00')
    assert.ok(body.messages[0].content.includes('2026-09-28T09:00:00-07:00'))
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ intent: 'query', message: '当前时间' }) } }] }))
  })
  const send = (timeZone: unknown) => worker.fetch(new Request('https://relay.example/ai/propose', { method: 'POST', headers: { Origin: 'https://planner.example', 'Content-Type': 'application/json', Authorization: 'Bearer synthetic' }, body: JSON.stringify({ mode: 'agent', preset: 'deepseek', instruction: '现在几点', timeZone, snapshot }) }), { APP_URL: 'https://planner.example/', AUTH_STATE_SECRET: '' })
  assert.equal((await send('America/Los_Angeles')).status, 200)
  assert.equal((await send('invalid')).status, 400)
  assert.equal((await send({ timeZone: 'UTC' })).status, 400)
  assert.equal(calls, 1)
})
