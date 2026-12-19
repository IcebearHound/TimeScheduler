import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import { preview } from 'vite'
import { openAgentFromWorkspace, openNewAgentSettings } from './ui-actions.mjs'

const directory = resolve('test-results/agent-planning')
await mkdir(directory, { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const browser = await chromium.launch()
const errors = [], violations = []
let page, agent, mobile, width
const button = name => agent.getByRole('button', { name, exact: true })
const click = name => button(name).click()
const wait = name => button(name).waitFor()
const events = () => page.evaluate(() => JSON.parse(localStorage.getItem('eventStore')).events.map(pair => pair[1]))
const send = async text => { await agent.getByLabel('发送给 Agent').fill(text); await click('发送') }
const previewButton = '确认应用到存档'
const check = async (name, audit = false) => {
  const tag = name + '-' + width
  await page.mouse.move(0, 0)
  const clipped = await agent.evaluate(root => {
    const all = [root, ...root.querySelectorAll('.agent-flow,.agent-scroll,.agent-plan-footer,.agent-prompt-card,.agent-review,.agent-window-header,.agent-popover')]
    return all.filter(e => e.offsetWidth && e.scrollWidth > e.clientWidth + 1).map(el => el.className + ': ' + el.scrollWidth + '/' + el.clientWidth)
  })
  await agent.screenshot({ path: resolve(directory, tag + '.png') })
  assert.deepEqual(clipped, [], tag + ' must fit its panel')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (audit) {
    const scan = await new AxeBuilder({ page }).include('[data-agent-window]').withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()
    for (const v of scan.violations) violations.push({ tag, rule: v.id, nodes: v.nodes.map(n => ({ target: n.target, reason: n.failureSummary })) })
  }
}

function seed() {
  if (localStorage.getItem('eventStore')) return
  const date = (day, hour, min = 0) => new Date(2026, 11, day, hour, min)
  const type = { id: 'course', name: '课程', category: 'course', color: '#3876ed', emoji: '' }
  const chain = { id: 'math', name: '高等数学', typeId: type.id, color: type.color, defaultReminders: [] }
  const entry = (id, name, startTime, endTime, properties = {}) => [id, {
    id, name, startTime, endTime, chainId: chain.id, typeId: type.id, reminders: [], isHighlight: false, priority: 0, properties,
  }]
  const data = {
    semesterStartDate: date(1, 0), eventTypes: [[type.id, type]], eventChains: [[chain.id, chain]], events: [
      entry('past','通宵复习',date(18,23),date(19,1)),
      entry('class','微积分',date(19,9),date(19,11,5),{ location: '教学楼 B203' }),
      entry('discussion','习题讨论',date(19,10,45),date(19,12)),
      entry('lab','计算机实验',date(19,14),date(19,15,45)),
      entry('study','课程研讨',date(20,14),date(20,15,20)),
      entry('late','习题一',date(18,21),date(18,21,30),{ taskKind: '作业', completed: 'false', notes: '保留原有备注' }),
      entry('due','实验报告',date(22,15),date(22,15,30),{ taskKind: '实验报告', completed: 'false' }),
      entry('exam','期末测验',date(23,10),date(23,12),{ taskKind: '考试' }),
    ],
  }
  localStorage.setItem('eventStore', JSON.stringify(data))
}

try {
  for (const [w, h, colorScheme] of [[1440, 900, 'light'], [390, 844, 'dark'], [320, 568, 'light']]) {
    width = w; mobile = width < 1100
    const context = await browser.newContext({ viewport: { width, height: h }, locale: 'zh-CN', hasTouch: mobile, timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce', colorScheme })
    page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', e => errors.push(e.message))
    const network = [], requests = []
    page.on('request', r => {
      if (!r.url().startsWith(server.resolvedUrls.local[0])) network.push(r.url())
      if (/xlsx-.*\.js/.test(r.url())) errors.push('Spreadsheet parser downloaded before it was needed')
    })
    await page.clock.setFixedTime(new Date('2026-12-19T02:05:00Z'))
    await page.addInitScript(seed)
    await page.goto(server.resolvedUrls.local[0])
    await openAgentFromWorkspace(page, mobile)
    agent = page.locator('[data-agent-window]')
    await wait('连接 AI 模型')
    const initial = await events()
    await agent.locator('.agent-day-title').filter({ hasText: '今天有 4 项日程' }).waitFor()
    assert.match(await agent.locator('.agent-tools').textContent(), /今天 12:00–13:00 有空/)
    assert.match(await agent.locator('.agent-tools').textContent(), /1 项已逾期 · 7 天内有 1 项待交/)
    assert.match(await agent.locator('.agent-tools').textContent(), /未来 7 天有 2 项日程重叠/)
    assert.equal(initial.length, 8)
    assert.ok(await agent.locator('.agent-log > .agent-scroll').evaluate(e => e.scrollHeight <= e.clientHeight + 1), 'All home actions should fit without scrolling')
    await check('today', true)
    if (!mobile) assert.ok(await agent.getByLabel('发送给 Agent').evaluate(e => e === document.activeElement))
    await agent.getByRole('button', { name: /期末测验.*安排复习/ }).click()
    await agent.getByRole('heading', { name: '安排考前复习' }).waitFor()
    assert.equal(await agent.getByLabel('日程名称').inputValue(), '复习：期末测验')
    await click('返回对话')
    assert.deepEqual(await events(), initial)
    if (width === 390) {
      await page.setViewportSize({ width: 820, height: 1024 })
      await page.waitForFunction(() => document.querySelector('[data-agent-window]')?.offsetWidth === 620)
      assert.equal(await agent.getAttribute('aria-modal'), 'true')
      await page.keyboard.press('Shift+Tab')
      assert.ok(await agent.evaluate(el => el.contains(document.activeElement)), 'Tab focus remains in the tablet dialog')
      await check('tablet')
      await page.mouse.click(16, 150)
      await agent.waitFor({ state: 'hidden' })
      await page.setViewportSize({ width, height: h })
      await openAgentFromWorkspace(page, true)
    }
    if (w === 320) {
      await agent.getByLabel('发送给 Agent').focus()
      await page.setViewportSize({ width, height: 340 })
      await agent.getByLabel('发送给 Agent').fill('明天有课吗？')
      await check('keyboard')
      const toolbar = await button('发送').boundingBox()
      assert.ok(toolbar.y > 0 && toolbar.y + toolbar.height < 340)
      await agent.getByRole('button', { name: /^选择模型与 API/ }).click()
      await check('keyboard-menu')
      await page.keyboard.press('Escape')
      await agent.getByLabel('发送给 Agent').fill('')
      await page.setViewportSize({ width, height: h })
    }
    if (!mobile) {
      await click('放大 Agent')
      await check('wide')
      await page.mouse.click(8, 100)
      await agent.waitFor({ state: 'hidden' })
      await openAgentFromWorkspace(page, false)
      await click('还原 Agent 大小')
      await click('Agent 停靠位置')
      await page.keyboard.press('Escape')
      await agent.getByRole('menu', { name: 'Agent 停靠位置' }).waitFor({ state: 'hidden' })
      assert.equal(await button('Agent 停靠位置').getAttribute('aria-expanded'), 'false')
      await click('Agent 停靠位置')
      await agent.getByRole('menuitem', { name: '吸附左边栏' }).click()
      await check('narrow')
      await click('Agent 停靠位置')
      await agent.getByRole('menuitem', { name: '吸附右边栏' }).click()
    }
    await agent.getByRole('button', { name: /^找空档排自习/ }).click()
    await agent.getByLabel('日程名称').fill('线性代数复习')
    await click('自定')
    await agent.getByLabel('自定时长（分钟）').fill('0')
    assert.ok(await button('预览安排').isDisabled())
    await agent.getByLabel('自定时长（分钟）').fill('25')
    assert.equal(await agent.getByLabel('12月19日 周六的空档').locator('option:checked').innerText(), '12:00–12:25')
    await click('90')
    await click('下午')
    await click('选前 3 天')
    assert.equal(await agent.getByLabel('12月19日 周六的空档').locator('option:checked').innerText(), '12:00–13:30')
    assert.equal(await agent.getByLabel('12月19日 周六的空档').locator('option', { hasText: '14:00–15:30' }).count(), 0)
    await check('plan', true)
    await click('预览安排')
    await wait(previewButton)
    await agent.getByText('即将应用 3 项操作', { exact: true }).waitFor()
    assert.deepEqual(await events(), initial)
    await agent.getByRole('checkbox', { name: /^应用第 2 项/ }).uncheck()
    await check('batch', true)
    await click(previewButton)
    await wait('撤销这批修改')
    await agent.getByText('新增 2 项 · 未选 1 项', { exact: true }).waitFor()
    const scheduled = (await events()).slice(initial.length)
    assert.deepEqual(scheduled.map(e => e.startTime), ['2026-12-19T04:00:00.000Z','2026-12-21T04:00:00.000Z'])
    assert.ok(scheduled.every(e => e.name === '线性代数复习' && Date.parse(e.endTime) - Date.parse(e.startTime) === 90 * 60000))
    await send('明天上午九点有课吗？')
    await agent.getByText(/09:00没有课程/).waitFor()
    assert.equal(await agent.locator('.agent-answer').last().getByRole('button', { name: '撤销这批修改' }).count(), 0, 'undo belongs only to its receipt')
    await click('撤销这批修改')
    await agent.getByText('已撤销这批修改。', { exact: true }).waitFor()
    assert.deepEqual(await events(), initial)

    await click('新建对话')
    await agent.getByRole('button', { name: /^检查日程冲突/ }).click()
    await agent.getByRole('button', { name: /^定位：\s*微积分/ }).waitFor()
    assert.equal(await agent.getByRole('button', { name: /^定位：/ }).count(), 2)
    await click('日程操作：习题讨论')
    await click('改期')
    await agent.getByRole('radio', { name: '12月19日 周六' }).check()
    await click('预览安排')
    await wait(previewButton)
    assert.match(await agent.locator('.agent-diff del').innerText(), /10:45–12:00/)
    await check('move', true)
    await click('取消预览')
    assert.deepEqual(await events(), initial)

    await click('新建对话')
    await agent.getByRole('button', { name: /^查看近期截止/ }).click()
    await click('日程操作：习题一')
    await check('deadlines', true)
    await click('标为完成')
    await wait(previewButton)
    assert.equal((await events()).find(e => e.id === 'late').properties.completed, 'false')
    await click(previewButton)
    await wait('撤销这批修改')
    const task = (await events()).find(e => e.id === 'late')
    assert.equal(task.properties.completed, 'true')
    assert.equal(task.properties.notes, '保留原有备注')
    await click('撤销这批修改')
    assert.deepEqual(await events(), initial)

    const prepare = agent.getByRole('button', { name: /^安排准备时间/ })
    assert.equal(await prepare.count(), 1, 'An overdue item cannot be prepared in the past')
    await prepare.click()
    await agent.getByRole('heading', { name: '安排准备时间' }).waitFor()
    assert.equal(await agent.getByLabel('日程名称').inputValue(), '准备：实验报告')
    assert.equal(await agent.getByLabel('空档起始日期').getAttribute('max'), '2026-12-22')
    assert.ok(await button('查看后七天').isDisabled())
    const last = agent.getByLabel('12月22日 周二的空档')
    assert.equal(await last.locator('option').last().innerText(), '14:00–15:00', 'No time after the report is due')
    await agent.getByRole('checkbox', { name: '12月22日 周二', exact: true }).check()
    await last.selectOption({ label: '14:00–15:00' })
    await check('preparation', true)
    await click('预览安排')
    await wait(previewButton)
    await click('调整：准备：实验报告')
    await agent.getByLabel('结束', { exact: true }).fill('2026-12-22T16:00')
    await agent.getByRole('alert').filter({ hasText: /不能超过/ }).waitFor()
    assert.ok(await button('更新预览').isDisabled())
    await click('放弃调整')
    assert.deepEqual(await events(), initial)
    await click(previewButton)
    await wait('撤销这批修改')
    const after = await events()
    assert.deepEqual(after.slice(0, initial.length), initial)
    assert.equal(after.length, initial.length + 1)
    assert.equal(after.at(-1).name, '准备：实验报告')
    assert.equal(after.at(-1).endTime, '2026-12-22T07:00:00.000Z')
    await click('撤销这批修改')
    assert.deepEqual(await events(), initial)

    if (w === 320) {
      await click('添加附件或导入')
      await click('查看考试安排')
    } else await send('周三什么时候考试？')
    await agent.getByRole('button', { name: /^安排考前复习/ }).click()
    await agent.getByRole('heading', { name: '安排考前复习' }).waitFor()
    assert.equal(await agent.getByLabel('日程名称').inputValue(), '复习：期末测验')
    assert.equal(await agent.getByLabel('12月23日 周三的空档').locator('option').last().innerText(), '09:00–10:00')
    await click('返回对话')
    assert.deepEqual(await events(), initial)

    await click('新建对话')
    await send('明天 14:00–15:00 英语听力 @图书馆\n后天 09:00–10:00 模拟考试')
    await wait('顺延到下个空档')
    await check('overlap')
    await click('顺延到下个空档')
    await agent.getByText(/15:30–16:30/).waitFor()
    await click('调整：英语听力')
    await agent.getByLabel('名称', { exact: true }).fill('英语精听')
    await check('adjust', true)
    await click('更新预览')
    await click(previewButton)
    await wait('撤销这批修改')
    const added = (await events()).slice(-2)
    assert.equal(added[0].name, '英语精听')
    assert.equal(added[0].startTime, '2026-12-20T07:30:00.000Z')
    assert.equal(added[0].properties.location, '图书馆')
    assert.equal(added[1].name, '模拟考试')
    assert.deepEqual(network.filter(url => /^https?:/.test(url)), [], 'local tools must not use any remote service')

    if (!mobile) {
      // The calendar remains interactive at the side. A changed archive must reject old writes.
      await send('明天 17:00 读书')
      await wait(previewButton)
      await page.getByRole('button', { name: '撤销', exact: true }).click()
      await click(previewButton)
      await agent.getByRole('alert').filter({ hasText: /存档已变化/ }).waitFor()
      assert.deepEqual(await events(), initial)
      await click('取消预览')
    }
    await send('找明天下午两个小时空档')
    assert.equal(await button('下午').getAttribute('aria-pressed'), 'true')
    assert.equal(await button('120').getAttribute('aria-pressed'), 'true')
    await click('返回对话')
    assert.equal(await agent.getByLabel('发送给 Agent').inputValue(), '找明天下午两个小时空档')
    await click('发送')
    await click('选前 3 天')
    await click('预览安排')
    await wait(previewButton)
    assert.equal(await agent.getByLabel('发送给 Agent').inputValue(), '')
    await click('取消预览')
    await click('历史对话')
    await check('history', true)
    await click('返回对话')
    await page.route('https://api.deepseek.com/**', async route => {
      const input = JSON.parse(route.request().postDataJSON().messages[1].content)
      requests.push({ archive: input.archive, ...JSON.parse(input.instruction) })
      const result = { intent: 'query', message: '收到第 ' + requests.length + ' 条请求' }
      await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(result) } }] } })
    })
    await openNewAgentSettings(page)
    await check('settings', true)
    await agent.getByLabel('API Key', { exact: true }).fill('synthetic-local-test')
    await click('保存配置')
    await click('完成配置')
    await send('这周有哪些事？')
    await agent.getByText('收到第 1 条请求', { exact: true }).waitFor()
    assert.deepEqual(requests[0].conversation, [], 'local turns must not become provider history')
    assert.ok(requests[0].archive.events.some(e => e.name === '微积分'))
    const modelMenu = agent.getByRole('button', { name: /^选择模型与 API/ })
    await modelMenu.click()
    await agent.getByRole('checkbox', { name: /^附带日程/ }).uncheck()
    await check('context', true)
    await modelMenu.click()
    await send('帮我整理一段文字')
    await agent.getByText('收到第 2 条请求', { exact: true }).waitFor()
    assert.deepEqual(requests[1].archive.events, [])
    assert.deepEqual(requests[1].archive.eventChains, [])
    assert.deepEqual(requests[1].conversation, [])
    await click('历史对话')
    await agent.getByRole('button', { name: /^打开对话：\s*查看近期截止/ }).click()
    await wait('切换到 AI')
    assert.match(await modelMenu.innerText(), /本地助手/, 'Adding an API in another thread cannot switch a local thread to AI')
    await click('历史对话')
    await agent.getByRole('button', { name: /^打开对话：\s*明天 14:00/ }).click()
    await wait('仅对话 · 不附带日程')
    await page.reload()
    await openAgentFromWorkspace(page, mobile)
    await wait('仅对话 · 不附带日程')
    await modelMenu.click()
    await click('本地助手')
    await send('今天的日程')
    await agent.getByRole('button', { name: /^定位：\s*微积分/ }).waitFor()
    assert.equal(requests.length, 2)
    assert.ok(!await page.evaluate(() => JSON.stringify(localStorage).includes('synthetic-local-test')))
    assert.deepEqual(errors, [])
    await context.close()
    console.log('PASS: ' + width + 'px · ' + colorScheme + ' · local calendar, 7-day slots, deadline and exam preparation, review, conflict shift, undo, model context isolation')
  }
  await writeFile(resolve(directory, 'accessibility.json'), JSON.stringify(violations, null, 2))
  assert.deepEqual(violations, [])
} catch (e) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: resolve(directory, 'failure.png') })
    console.error((await agent.innerText()).slice(-1200))
  }
  throw e
} finally { await browser.close(); await server.close() }
