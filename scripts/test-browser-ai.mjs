import { openAgentFromWorkspace, openNewAgentSettings } from './ui-actions.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { chromium } from 'playwright'

const output = resolve('test-results/browser-ai'); await mkdir(output, { recursive: true })
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname.replace(/^\/TimeScheduler\//, '') || 'index.html'
    const target = resolve('dist', path), root = resolve('dist')
    if (!target.startsWith(root + '/') && !target.startsWith(root + '\\')) throw new Error('Invalid path')
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' })[extname(target)] || 'application/octet-stream')
    res.end(await readFile(target))
  } catch { res.writeHead(404); res.end() }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const browser = await chromium.launch({ headless: true })


let page
let responseMode = 'ok', calls = 0
try {
  for (const width of [390, 320, 1440]) {
    page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 500 })
    const errors = [], localRequests = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => { if (req.url().includes(':4318')) localRequests.push(req.url()) })
    await page.addInitScript(() => { localStorage.setItem('hasSeenWelcomeGuide', 'true'); localStorage.setItem('notificationPromptSeen', 'true') })
    await page.route(/^https:\/\/(api\.deepseek\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com)\//, async route => {
      const req = route.request(); calls++
      assert.ok(!req.url().includes('synthetic-api-key'))
      const provider = req.url().includes('anthropic') ? 'anthropic' : req.url().includes('googleapis') ? 'gemini' : 'openai'
      const header = provider === 'anthropic' ? 'x-api-key' : provider === 'gemini' ? 'x-goog-api-key' : 'authorization'
      assert.ok(req.headers()[header].includes('synthetic-api-key'))
      if (provider === 'anthropic') assert.equal(req.headers()['anthropic-dangerous-direct-browser-access'], 'true')
      const input = req.postDataJSON()
      const content = provider === 'gemini' ? input.contents[0].parts[0].text : input.messages[provider === 'openai' ? 1 : 0].content
      const { archive } = JSON.parse(content)
      if (responseMode === '401') return route.fulfill({ status: 401, body: '{}' })
      if (responseMode === 'network') return route.abort('failed')
      if (responseMode === 'slow') { await new Promise(r => setTimeout(r, 1500)) }
      const actions = responseMode === 'invalid' ? [{ op: 'delete_event', id: 'does-not-exist' }] : [{ op: 'create_event', event: { name: '手机 AI 作业', startTime: '2026-09-18T10:00:00+08:00', endTime: '2026-09-18T11:00:00+08:00', chainId: '', typeId: archive.eventTypes[0].id, reminders: [], properties: { taskKind: '作业' }, isHighlight: false, priority: 0 } }]
      const raw = JSON.stringify({ intent: 'edit', message: '请确认操作预览', actions })
      const payload = provider === 'anthropic' ? { content: [{ type: 'text', text: raw }] } : provider === 'gemini' ? { candidates: [{ content: { parts: [{ text: raw }] } }] } : { choices: [{ message: { content: raw } }] }
      await route.fulfill({ json: payload })
    })
    const openAI = async () => {
      if (await page.getByLabel('发送给 Agent').isVisible()) return
      await openAgentFromWorkspace(page, width < 500)
    }
    const count = () => page.evaluate(() => JSON.parse(localStorage.getItem('eventStore'))?.events.length || 0)
    await page.goto(`http://127.0.0.1:${server.address().port}/TimeScheduler/`)
    await openAI()
    assert.ok(!(await page.locator('body').innerText()).includes('npm'))
    for (const preset of ['deepseek', 'anthropic', 'gemini']) {
      if (preset === 'deepseek') await openNewAgentSettings(page)
      else {
        await page.getByRole('button', { name: /^选择模型与 API/ }).click()
        await page.getByRole('button', { name: '管理 API 配置', exact: true }).click()
        await page.getByRole('button', { name: '＋ 添加 API Key', exact: true }).click()
      }
      await page.getByLabel('AI 服务商').selectOption(preset)
      await page.getByLabel('API Key', { exact: true }).fill('synthetic-api-key')
      await page.getByRole('button', { name: '保存配置', exact: true }).click()
      await page.getByText('已加密保存，可继续对话', { exact: true }).waitFor()
      await page.getByRole('button', { name: '完成配置', exact: true }).click()
      await page.getByLabel('发送给 Agent').fill('添加手机 AI 作业')
      const before = await count()
      await page.getByRole('button', { name: '发送', exact: true }).click()
      await page.getByText('即将应用 1 项操作', { exact: true }).waitFor()
      assert.equal(await count(), before, 'Generation must not mutate archive')
      await page.getByRole('button', { name: '确认应用到存档', exact: true }).click()
      if (width < 500) await page.locator('[data-agent-window]').waitFor({ state: 'hidden' })
      await openAI()
      await page.getByText('已应用到日程，可整体撤销。', { exact: true }).last().waitFor()
      assert.equal(await count(), before + 1)
    }
    assert.equal(await page.getByLabel('API Key', { exact: true }).count(), 0)
    const vault = await page.evaluate(() => new Promise((resolve, reject) => { const r = indexedDB.open('time-scheduler-private'); r.onsuccess = () => { const db = r.result; const tx = db.transaction('vault'); const a = tx.objectStore('vault').get('ai-api-profiles'), b = tx.objectStore('vault').get('device-key'); tx.oncomplete = () => { resolve({ encrypted: a.result.data instanceof ArrayBuffer, extractable: b.result.extractable, raw: JSON.stringify(a.result) }); db.close() }; tx.onerror = reject }; r.onerror = reject }))
    assert.equal(vault.encrypted, true); assert.equal(vault.extractable, false); assert.ok(!vault.raw.includes('synthetic-api-key'))
    assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes('synthetic-api-key'))
    await page.reload(); await openAI()
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="API 配置"] option').length === 3)
    await page.getByLabel('发送给 Agent').fill('再添加一项任务')
    for (const mode of ['401', 'network', 'invalid']) {
      responseMode = mode
      const before = await count()
      await page.getByRole('button', { name: '发送', exact: true }).click()
      await page.getByRole('button', { name: '发送', exact: true }).waitFor({ state: 'visible' })
      await page.waitForFunction(() => [...document.querySelectorAll('[role="alert"]')].some(el => !el.textContent.includes('正在')))
      assert.equal(await page.getByRole('button', { name: '确认应用到存档', exact: true }).count(), 0)
      assert.equal(await count(), before)
    }
    responseMode = 'slow'
    const userMessagesBeforeCancel = await page.evaluate(() => JSON.parse(localStorage.getItem('time-scheduler-agent-history-v1')).threads.flatMap(t => t.messages).filter(m => m.role === 'user').length)
    await page.getByRole('button', { name: '发送', exact: true }).click()
    await page.getByLabel('发送给 Agent').fill('下一条问题先保留在草稿中')
    await page.getByRole('button', { name: '取消请求', exact: true }).click()
    await page.getByText('请求已取消', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('发送给 Agent').inputValue(), '下一条问题先保留在草稿中')
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('time-scheduler-agent-history-v1')).threads.flatMap(t => t.messages).filter(m => m.role === 'user').length), userMessagesBeforeCancel + 1, 'Stopping generation must not submit the form again')
    responseMode = 'ok'
    await page.getByRole('button', { name: '重试', exact: true }).click()
    await page.getByText('即将应用 1 项操作', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('发送给 Agent').inputValue(), '下一条问题先保留在草稿中')
    await page.getByLabel('发送给 Agent').fill('')
    await page.getByRole('button', { name: '取消预览', exact: true }).click()
    await page.getByText('预览已取消', { exact: true }).waitFor()
    await page.getByRole('button', { name: /^选择模型与 API/ }).click()
    await page.getByRole('button', { name: '管理 API 配置', exact: true }).click()
    for (let remaining = 3; remaining > 0; remaining--) {
      await page.getByRole('button', { name: '删除', exact: true }).first().click()
      await page.getByRole('button', { name: '确认删除配置', exact: true }).click()
      await page.waitForFunction(n => [...document.querySelectorAll('#ai-settings button')].filter(b => b.textContent === '删除').length === n, remaining - 1)
    }
    await page.getByRole('button', { name: '关闭 API 配置，返回对话', exact: true }).click()
    assert.equal(await page.getByRole('button', { name: '发送', exact: true }).isDisabled(), true)
    await page.screenshot({ path: resolve(output, `ai-${width}.png`) })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(localRequests, []); assert.deepEqual(errors, [])
    await page.close()
  }
  console.log('PASS: key-only mobile/desktop AI presets, three protocols, no local service, encrypted key persistence, preview-before-apply, reload, clear, cancellation, bad keys/network/invalid actions')
} catch (error) { if (page && !page.isClosed()) { console.error((await page.locator('body').innerText()).slice(-2500)); await page.screenshot({ path: resolve(output, 'failure.png') }) }; throw error }
finally { await browser.close(); await new Promise(r => server.close(r)) }
