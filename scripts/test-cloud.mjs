import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import worker from '../worker/index.ts'
import cloudWorker, { CloudAccounts } from '../worker/cloud.ts'
import { cloudDatabase } from '../tests/cloudDatabase.ts'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

const output = resolve('test-results/cloud'); await mkdir(output, { recursive: true })
const dist = resolve(output, 'dist')
const env = { APP_URL: '', AUTH_STATE_SECRET: 'synthetic-state-secret-for-browser-testing', GITHUB_CLIENT_ID: 'synthetic-github-id', GITHUB_CLIENT_SECRET: 'synthetic-github-secret', GITEE_CLIENT_ID: 'synthetic-gitee-id', GITEE_CLIENT_SECRET: 'synthetic-gitee-secret' }
const repos = new Map(), codes = new Set(), errors = [], requests = []
const originalFetch = globalThis.fetch
let sequence = 0
const refreshes = { github: 0, gitee: 0 }, userReads = { github: 0, gitee: 0 }
const challenges = new Map()
let managed = false
const cloudEnv = { APP_URL: '', CF_LOGIN_CLIENT_ID: 'test-cf', OPENAI_CLIENT_ID: 'test-oa', ACCOUNTS: { getByName: () => accounts } }
const accounts = new CloudAccounts({ storage: cloudDatabase() }, cloudEnv)
const authCodes = new Map()
const { privateKey, publicKey } = await generateKeyPair('RS256')
const email = 'test@example.com'
globalThis.fetch = async (url, init) => {
  const uri = new URL(url), provider = uri.hostname === 'gitee.com' ? 'gitee' : 'github'
  const json = (data, status = 200) => new Response(JSON.stringify(data), { status })
  if (uri.href === 'https://auth.openai.com/.well-known/jwks.json') {
    return json({ keys: [{ ...await exportJWK(publicKey), kid: 'test', alg: 'RS256' }] })
  }
  if (uri.href === 'https://api.cloudflare.com/client/v4/user') {
    assert.equal(init.headers.Authorization, 'Bearer simulated-cf-access-token')
    return json({ success: true, result: { id: 'test-cf-user', email } })
  }
  if (['https://dash.cloudflare.com/oauth2/token', 'https://auth.openai.com/api/accounts/oauth/token'].includes(uri.href)) {
    const params = init.body, code = params.get('code'), query = authCodes.get(code)
    authCodes.delete(code)
    assert.equal(params.get('client_id'), query.get('client_id'))
    assert.equal(params.get('redirect_uri'), query.get('redirect_uri'))
    assert.equal(Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(params.get('code_verifier')))).toString('base64url'), query.get('code_challenge'))
    if (uri.hostname === 'dash.cloudflare.com') return json({ access_token: 'simulated-cf-access-token' })
    const id_token = await new SignJWT({ nonce: query.get('nonce'), email, email_verified: true })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuer('https://auth.openai.com').setAudience('test-oa')
      .setSubject('test-oa-user').setIssuedAt().setExpirationTime('5m').sign(privateKey)
    return json({ id_token })
  }
  if (uri.pathname.endsWith('/access_token') || uri.pathname === '/oauth/token') {
    const params = init.body
    assert.equal(params.get('client_secret'), `synthetic-${provider}-secret`)
    if (params.get('grant_type') === 'refresh_token') {
      assert.equal(params.get('refresh_token'), `synthetic-${provider}-refresh-token`)
      ++refreshes[provider]
      return json({ access_token: `synthetic-${provider}-access-token`, refresh_token: `synthetic-${provider}-refresh-token`, expires_in: 3600 })
    }
    if (provider === 'github') assert.equal(Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(params.get('code_verifier')))).toString('base64url'), challenges.get(params.get('code')))
    assert.ok(params.get('code') && !codes.has(params.get('code'))); codes.add(params.get('code'))
    return json({ access_token: `synthetic-${provider}-access-token`, refresh_token: `synthetic-${provider}-refresh-token`, expires_in: 1, refresh_token_expires_in: 15897600 })
  }
  assert.equal(init.headers.Authorization, `Bearer synthetic-${provider}-access-token`)
  assert.equal(init.redirect, 'error')
  const path = uri.pathname.replace('/api/v5', ''), repo = repos.get(provider)
  if (path === '/user') { ++userReads[provider]; return json({ login: 'test-user', id: 123 }) }
  if (path === '/user/repos') {
    const data = JSON.parse(init.body); assert.equal(data.private, true); assert.equal(data.name, 'time-scheduler-private')
    assert.ok(!repo); repos.set(provider, { private: true, default_branch: 'main', html_url: `https://${provider}.com/test-user/time-scheduler-private`, file: undefined })
    return json(repos.get(provider), 201)
  }
  if (path === '/repos/test-user/time-scheduler-private') return json(repo || {}, repo ? 200 : 404)
  if (path.endsWith('/contents/time-scheduler-archive.json')) {
    if (init.method === 'GET') return json(repo?.file || {}, repo?.file ? 200 : 404)
    const data = JSON.parse(init.body)
    if (data.sha !== repo.file?.sha) return json({ error: 'conflict' }, 409)
    repo.file = { encoding: 'base64', content: data.content, sha: `revision-${++sequence}` }
    return json({ content: repo.file })
  }
  throw new Error(`Unexpected upstream request: ${path}`)
}
const snapshot = provider => { const file = repos.get(provider)?.file; return file ? JSON.parse(Buffer.from(file.content, 'base64').toString('utf8')).snapshot : undefined }
const waitUntil = async (predicate, message) => { for (let i = 0; i < 150; i++) { if (await predicate()) return; await new Promise(r => setTimeout(r, 100)) }; throw new Error(message) }
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, env.APP_URL)
    if (url.pathname.startsWith('/TimeScheduler/')) {
      const path = resolve(dist, url.pathname.slice('/TimeScheduler/'.length) || 'index.html')
      assert.ok(path.startsWith(dist + '/') || path.startsWith(dist + '\\'))
      const data = await readFile(path)
      res.writeHead(200, { 'Content-Type': ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' })[extname(path)] || 'application/octet-stream' }); res.end(data)
    } else {
      const chunks = []; for await (const chunk of req) chunks.push(chunk)
      const request = new Request(url, { method: req.method, headers: req.headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) })
      const response = managed ? await cloudWorker.fetch(request, cloudEnv) : await worker.fetch(request, env)
      res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()))
    }
  } catch (e) { errors.push(e.message); res.writeHead(500); res.end('Test server failure') }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
env.APP_URL = `http://127.0.0.1:${server.address().port}/TimeScheduler/`
cloudEnv.APP_URL = env.APP_URL
let browser
try {
  const build = endpoint => new Promise((resolveBuild, reject) => {
    const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--outDir', dist], {
      env: { ...process.env, VITE_AUTH_SERVICE_URL: endpoint, VITE_CLOUD_SERVICE_URL: managed ? new URL(env.APP_URL).origin : '' },
      stdio: 'pipe', windowsHide: true,
    })
    let output = ''; child.stdout.on('data', d => { output += d }); child.stderr.on('data', d => { output += d })
    child.on('error', reject); child.on('exit', code => code === 0 ? resolveBuild() : reject(new Error(output)))
  })
  await build(new URL(env.APP_URL).origin)
  browser = await chromium.launch({ headless: true })
  const createDevice = async (deny = false) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(e.message)); page.on('request', r => requests.push(r.url()))
    await context.addInitScript(() => { localStorage.setItem('hasSeenWelcomeGuide', 'true'); localStorage.setItem('notificationPromptSeen', 'true') })
    for (const provider of ['github', 'gitee']) await context.route(`https://${provider}.com/**`, route => {
      const url = new URL(route.request().url()), callback = new URL(url.searchParams.get('redirect_uri'))
      if (deny) { callback.searchParams.set('error', 'access_denied'); callback.searchParams.set('state', url.searchParams.get('state')); return route.fulfill({ status: 302, headers: { Location: callback.href } }) }
      const code = `synthetic-${provider}-code-${crypto.randomUUID()}`
      if (provider === 'github') { assert.equal(url.searchParams.get('code_challenge_method'), 'S256'); assert.equal(url.searchParams.get('prompt'), 'select_account'); challenges.set(code, url.searchParams.get('code_challenge')) }
      callback.searchParams.set('code', code); callback.searchParams.set('state', url.searchParams.get('state'))
      return route.fulfill({ status: 302, headers: { Location: callback.href } })
    })
    if (managed) for (const host of ['auth.openai.com', 'dash.cloudflare.com']) {
      await context.route('https://' + host + '/**', route => {
        const query = new URL(route.request().url()).searchParams, callback = new URL(query.get('redirect_uri'))
        assert.equal(query.get('code_challenge_method'), 'S256')
        const code = crypto.randomUUID()
        authCodes.set(code, query)
        callback.searchParams.set('state', query.get('state'))
        callback.searchParams.set('code', code)
        return route.fulfill({ status: 302, headers: { Location: callback.href } })
      })
    }
    await page.goto(env.APP_URL)
    return { page, context }
  }
  const openAccount = async (page, provider = 'github') => {
    await page.getByRole('button', { name: '用户', exact: true }).click()
    await page.getByRole('button', { name: `${provider === 'github' ? 'GitHub' : 'Gitee'} 登录与同步`, exact: true }).click()
    await page.getByRole('dialog', { name: '云同步' }).waitFor()
    assert.equal(await page.getByRole('dialog').getByText(/npm|配对码|Client Secret|Client ID|口令/).count(), 0)
  }
  const login = async (device, provider) => {
    await openAccount(device.page, provider)
    await device.page.getByRole('button', { name: `使用 ${provider === 'github' ? 'GitHub' : 'Gitee'} 账号登录` }).click()
    await device.page.getByText('所有更改已同步', { exact: true }).waitFor()
    assert.equal(new URL(device.page.url()).hash, '')
  }
  const addTask = async (page, name) => {
    if (await page.getByRole('dialog').count()) await page.getByRole('button', { name: '关闭云同步' }).click()
    await page.getByRole('button', { name: '课程', exact: true }).click()
    await page.getByRole('button', { name: '＋ 添加作业 / 实验', exact: true }).click()
    await page.getByRole('menuitem', { name: '快捷添加' }).click()
    const courseOptions = await page.getByLabel('课程', { exact: true }).locator('option').evaluateAll(options => options.map(o => ({ id: o.value, name: o.textContent })))
    const mathCourse = courseOptions.find(o => o.name === '高等数学')
    await page.getByLabel('课程', { exact: true }).selectOption(mathCourse?.id || '__new_course__')
    if (!mathCourse) await page.getByLabel('新课程名称', { exact: true }).fill('高等数学')
    await page.getByLabel('名称', { exact: true }).fill(name)
    await page.getByLabel('作业截止时间', { exact: true }).fill('2026-10-18T23:59')
    await page.getByRole('button', { name: '保存任务', exact: true }).click()
    await page.getByText('已保存到事件链，可撤销', { exact: true }).waitFor()
    await page.getByRole('button', { name: '收起详情面板' }).click()
  }
  const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('eventStore')).events.map(([, e]) => e))
  const cancelled = await createDevice(true)
  await openAccount(cancelled.page)
  await cancelled.page.getByRole('button', { name: '使用 GitHub 账号登录' }).click()
  await cancelled.page.getByText(/你已取消 GitHub\/Gitee 授权/).waitFor()
  assert.equal(new URL(cancelled.page.url()).hash, '')
  assert.equal(codes.size, 0); assert.equal(repos.size, 0)
  await cancelled.context.close()
  const first = await createDevice()
  await login(first, 'github')
  assert.equal(await first.page.getByRole('link', { name: '管理 GitHub 授权' }).getAttribute('href'), 'https://github.com/settings/connections/applications/synthetic-github-id')
  assert.equal(refreshes.github, 1); assert.equal(userReads.github, 2, 'Login and refreshed token must both verify identity')
  await first.page.screenshot({ path: resolve(output, 'mobile-signed-in.png') })
  await addTask(first.page, '自动同步作业')
  await waitUntil(() => snapshot('github')?.events.some(e => e.name === '自动同步作业'), 'Automatic upload did not run')
  const second = await createDevice(); await login(second, 'github')
  assert.equal((await stored(second.page)).length, 1)
  await first.context.setOffline(true)
  await addTask(first.page, '离线添加作业')
  assert.equal(snapshot('github').events.length, 1)
  await first.context.setOffline(false)
  await waitUntil(() => snapshot('github').events.length === 2, 'Offline changes were not uploaded after reconnect')
  await second.page.reload()
  await waitUntil(async () => (await stored(second.page)).length === 2, 'Second device did not automatically recover changes')
  assert.equal(codes.size, 2, 'Reload must reuse the encrypted login instead of another OAuth flow')
  // Create competing edits while both devices are offline, then reconnect in order.
  const editNotes = async (page, notes) => {
    if (await page.getByRole('dialog').count()) await page.getByRole('button', { name: '关闭云同步' }).click()
    await page.getByRole('button', { name: '课程', exact: true }).click()
    await page.getByText(/全部课程任务 ·/).click()
    await page.locator('[aria-label="课程任务线路"]').getByRole('button', { name: /自动同步作业/ }).click()
    await page.getByLabel('备注', { exact: true }).fill(notes)
    await page.getByRole('button', { name: '保存任务', exact: true }).click()
    await page.getByText('已保存到事件链，可撤销', { exact: true }).waitFor()
    await page.getByRole('button', { name: '收起详情面板' }).click()
  }
  // Load the lazy course editor while online, as on the first phone.
  await second.page.getByRole('button', { name: '课程', exact: true }).click()
  await second.page.getByText(/全部课程任务 ·/).waitFor()
  await second.page.getByRole('button', { name: '收起详情面板' }).click()
  await first.context.setOffline(true); await second.context.setOffline(true)
  await editNotes(first.page, '手机一的备注'); await editNotes(second.page, '手机二的备注')
  await first.context.setOffline(false)
  await waitUntil(() => snapshot('github').events.find(e => e.name === '自动同步作业')?.properties.notes === '手机一的备注', 'First edit not synced')
  await second.context.setOffline(false); await openAccount(second.page)
  await second.page.getByText('两台设备同时修改了同一项内容，自动同步已暂停。', { exact: true }).waitFor()
  await second.page.getByText(/同时修改了事件“自动同步作业” · 详情 · 备注/).waitFor()
  assert.equal(snapshot('github').events.find(e => e.name === '自动同步作业').properties.notes, '手机一的备注')
  await second.page.screenshot({ path: resolve(output, 'mobile-conflict.png') })
  await second.page.getByRole('button', { name: '采用云端版本' }).click()
  await second.page.getByText('所有更改已同步', { exact: true }).waitFor()
  const encryption = await first.page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open('time-scheduler-private', 1); r.onsuccess = () => resolve(r.result); r.onerror = reject })
    const read = name => new Promise(resolve => { const r = db.transaction('vault').objectStore('vault').get(name); r.onsuccess = () => resolve(r.result) })
    const key = await read('device-key'), account = await read('account')
    let exported = false; try { await crypto.subtle.exportKey('raw', key); exported = true } catch {}
    return { extractable: key.extractable, exported, ciphertext: [...new Uint8Array(account.data)], storage: JSON.stringify(localStorage) + JSON.stringify(sessionStorage) }
  })
  assert.equal(encryption.extractable, false); assert.equal(encryption.exported, false)
  assert.ok(!encryption.storage.includes('access-token')); assert.ok(!new TextDecoder().decode(new Uint8Array(encryption.ciphertext)).includes('access-token'))
  const gitee = await createDevice(); await login(gitee, 'gitee'); await addTask(gitee.page, 'Gitee 手机作业')
  await waitUntil(() => snapshot('gitee')?.events.length === 1, 'Gitee automatic sync failed')
  await openAccount(gitee.page, 'gitee'); await gitee.page.getByText('所有更改已同步', { exact: true }).waitFor()
  assert.equal(refreshes.gitee, 1, 'Expiring Gitee token must renew automatically')
  assert.equal(refreshes.github, 2, 'Both GitHub devices must renew their expiring tokens')
  await gitee.page.screenshot({ path: resolve(output, 'gitee-mobile-sync.png') })
  const otherTab = await gitee.context.newPage()
  await otherTab.goto(env.APP_URL); await openAccount(otherTab, 'gitee')
  await otherTab.getByText('所有更改已同步', { exact: true }).waitFor()
  await gitee.page.getByRole('button', { name: '退出登录', exact: true }).click()
  await gitee.page.getByRole('button', { name: '使用 Gitee 账号登录' }).waitFor()
  await otherTab.evaluate(() => window.dispatchEvent(new Event('focus')))
  await otherTab.getByRole('button', { name: '使用 Gitee 账号登录' }).waitFor()
  await otherTab.close()
  await gitee.page.reload(); await openAccount(gitee.page, 'gitee')
  await gitee.page.getByRole('button', { name: '使用 Gitee 账号登录' }).waitFor()
  assert.equal((await stored(gitee.page)).length, 1)
  assert.ok(!requests.some(url => url.includes(':4318') || url.includes('access-token') || url.includes('refresh-token')))
  assert.deepEqual(errors, [])
  console.log('PASS: mobile OAuth redirect for GitHub/Gitee, no local daemon/password/pairing, encrypted nonextractable browser key, auto private repo/readback, offline reconnect, second-device restore, reload without relogin, automatic token renewal, readable conflict resolution, cross-tab logout preserves events')
  for (const context of browser.contexts()) await context.close()
  await build('')
  const directRepo = {
    private: false, name: 'time-scheduler-private', default_branch: 'main',
    owner: { id: 123 }, html_url: 'https://github.com/test-user/time-scheduler-private',
  }
  const repoPath = '/repos/test-user/time-scheduler-private'
  const token = 'github_pat_synthetic_for_browser_testing'
  let file, writes = 0, expired = false, asBlob = false
  const directArchive = () => file && JSON.parse(Buffer.from(file.content, 'base64').toString('utf8')).snapshot
  const directDevice = async () => {
    const { context, page } = await createDevice()
    await context.route('https://api.github.com/**', async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method()
      const send = (json, status = 200) => route.fulfill({ json, status, headers: { 'Access-Control-Allow-Origin': '*' } })
      const auth = request.headers().authorization
      if (auth !== 'Bearer ' + token && auth !== 'Bearer ' + token + '_new') return send({}, 401)
      if (expired && auth === 'Bearer ' + token) return send({}, 401)
      if (method === 'GET' && url.pathname === '/user') return send({ login: 'test-user', id: 123 })
      if (method === 'GET' && url.pathname === repoPath) return send(directRepo)
      if (method === 'GET' && asBlob && url.pathname === repoPath + '/git/blobs/' + file.sha) return send(file)
      if (url.pathname === repoPath + '/contents/time-scheduler-archive.json') {
        if (method === 'GET' && url.search === '?ref=main') {
          if (!file) return send({}, 404)
          return send(asBlob ? { encoding: 'none', content: '', sha: file.sha, size: 1200000 } : file)
        }
        if (method === 'PUT' && directRepo.private) {
          const payload = request.postDataJSON()
          if (payload.sha !== file?.sha || payload.branch !== 'main') return send({}, 409)
          file = { content: payload.content, encoding: 'base64', sha: String(++writes).padStart(40, '0') }
          return send({ content: file }, 201)
        }
      }
      errors.push('Unexpected GitHub operation: ' + method + ' ' + url.pathname)
      return send({}, 403)
    })
    return { context, page }
  }
  const openDirect = async page => {
    await page.getByRole('button', { name: '用户', exact: true }).click()
    await page.getByRole('button', { name: '云同步', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '云同步' })
    await dialog.getByRole('note').filter({ hasText: '在中国大陆使用云同步，请先开启代理。' }).waitFor()
  }
  const check = async (page, value = token) => {
    await page.getByLabel('GitHub 令牌').fill(value)
    await page.getByRole('button', { name: '检查连接' }).click()
  }
  const hasSavedLogin = page => page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('time-scheduler-private')
      request.onsuccess = () => resolve(request.result)
      request.onerror = reject
    })
    try {
      return await new Promise((resolve, reject) => {
        const request = db.transaction('vault').objectStore('vault').count('account')
        request.onsuccess = () => resolve(request.result > 0)
        request.onerror = reject
      })
    } finally { db.close() }
  })
  const start = async page => {
    await page.getByRole('button', { name: '开启云同步' }).click()
    await page.getByText('所有更改已同步', { exact: true }).waitFor()
  }
  const phone = (await directDevice()).page
  await addTask(phone, '私有仓库直连作业')
  await openDirect(phone)
  await phone.getByLabel('GitHub 令牌').waitFor()
  await phone.screenshot({ path: resolve(output, 'direct-setup.png') })
  await check(phone, 'not-a-fine-grained-token')
  await phone.getByText(/请使用以 github_pat_/).waitFor()
  await check(phone)
  await phone.getByText(/不是私有仓库/).waitFor()
  directRepo.private = true
  await check(phone)
  await phone.getByText('暂无存档').waitFor()
  assert.equal(writes, 0, 'Checking a connection must not upload anything')
  assert.equal(await hasSavedLogin(phone), false, 'Checking must not persist the credential')
  await phone.screenshot({ path: resolve(output, 'direct-preview.png') })
  await start(phone)
  assert.equal(await hasSavedLogin(phone), true)
  assert.equal(directArchive().events[0].name, '私有仓库直连作业')
  assert.ok(!JSON.stringify(directArchive()).includes(token))
  assert.ok(!await phone.evaluate(value => (JSON.stringify(localStorage) + JSON.stringify(sessionStorage)).includes(value), token))
  const desktop = (await directDevice()).page
  await desktop.setViewportSize({ width: 1360, height: 850 })
  await desktop.getByRole('button', { name: '用户', exact: true }).click()
  await desktop.getByRole('button', { name: '设置', exact: true }).click()
  await desktop.getByRole('button', { name: /云同步/ }).click()
  await desktop.getByLabel('GitHub 令牌').waitFor()
  await desktop.screenshot({ path: resolve(output, 'direct-desktop.png') })
  const validFile = file
  file = { ...file, content: Buffer.from('{"version":1,"snapshot":{}}').toString('base64') }
  await check(desktop)
  await desktop.getByText(/云端存档核验失败/).waitFor()
  assert.equal(await hasSavedLogin(desktop), false)
  file = validFile
  asBlob = true
  await check(desktop)
  await desktop.getByText('1 项日程', { exact: true }).waitFor()
  assert.equal((await stored(desktop)).length, 0, 'Preview must not install remote events')
  await start(desktop)
  assert.equal((await stored(desktop))[0].name, '私有仓库直连作业')
  assert.equal(writes, 1, 'A new device should download, not overwrite')
  asBlob = false
  await phone.context().setOffline(true)
  await addTask(phone, '直连离线修改')
  assert.equal(writes, 1)
  await phone.context().setOffline(false)
  await waitUntil(() => directArchive().events.length === 2, 'Direct offline upload failed')
  await desktop.reload()
  await waitUntil(async () => (await stored(desktop)).length === 2, 'Direct encrypted login did not restore')
  await openDirect(desktop)
  await desktop.getByText('所有更改已同步', { exact: true }).waitFor()
  expired = true
  await desktop.getByRole('button', { name: '立即同步' }).click()
  await desktop.getByText(/GitHub 令牌无效或已过期/).waitFor()
  await desktop.getByRole('button', { name: '更新令牌' }).click()
  await check(desktop, token + '_new')
  await desktop.getByRole('button', { name: '确认更新令牌' }).click()
  await desktop.getByText('所有更改已同步', { exact: true }).waitFor()
  await desktop.getByRole('button', { name: '退出登录' }).click()
  // Reload immediately, without waiting for the asynchronous vault transaction.
  await desktop.reload()
  await openDirect(desktop)
  await desktop.getByLabel('GitHub 令牌').waitFor()
  assert.equal(await hasSavedLogin(desktop), false, 'Immediate reload must not restore signed-out credentials')
  assert.equal((await stored(desktop)).length, 2)
  assert.ok(!requests.some(url => url.includes(token)))
  assert.deepEqual(errors, [])
  console.log('PASS: static Pages build, private repository gate, read-only preview, direct upload, blob restore, second device, offline edits, credential renewal and logout')
  for (const context of browser.contexts()) await context.close()
  managed = true
  await build('')
  const managedLogin = async (provider, task) => {
    const { page } = await createDevice()
    if (task) await addTask(page, task)
    await openDirect(page)
    const button = page.getByRole('button', { name: '使用 ' + provider + ' 登录' })
    await button.waitFor()
    if (provider === 'Cloudflare' && task) await page.screenshot({ path: resolve(output, 'cloud-login.png') })
    await button.click()
    await page.getByRole('button', { name: '合并并开启同步' }).click()
    await page.getByText('所有更改已同步', { exact: true }).waitFor()
    assert.equal(new URL(page.url()).hash, '')
    return page
  }
  const cf = await managedLogin('Cloudflare', 'Cloudflare 日程')
  const oa = await managedLogin('ChatGPT', 'ChatGPT 日程')
  assert.deepEqual((await stored(oa)).map(e => e.name), ['ChatGPT 日程'], 'Identical emails must not link identities')
  const bind = cf.getByRole('button', { name: '绑定 ChatGPT', exact: true })
  await bind.click()
  await cf.getByText('合并后共 2 项日程').waitFor()
  await cf.screenshot({ path: resolve(output, 'cloud-review.png') })
  await cf.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal((await stored(cf)).length, 1)
  await bind.click()
  await cf.getByRole('button', { name: '确认合并并绑定' }).click()
  await cf.getByText(/两种登录方式已绑定/).waitFor()
  assert.equal((await stored(cf)).length, 2)
  await cf.screenshot({ path: resolve(output, 'cloud-bound.png') })
  await cf.getByText('导出合并前备份', { exact: true }).click()
  const exported = cf.waitForEvent('download')
  await cf.getByRole('button', { name: '另一账号 · 1 项' }).click()
  const beforeBind = JSON.parse(await readFile(await (await exported).path(), 'utf8'))
  assert.deepEqual(beforeBind.events.map(e => e.name), ['ChatGPT 日程'])
  assert.ok(!('accessToken' in beforeBind))
  await oa.getByRole('button', { name: '立即同步' }).click()
  await oa.getByText(/登录已失效/).waitFor()
  for (const provider of ['Cloudflare', 'ChatGPT']) {
    const device = await managedLogin(provider)
    await device.getByText(/两种登录方式已绑定/).waitFor()
    assert.deepEqual((await stored(device)).map(e => e.name).sort(), ['ChatGPT 日程', 'Cloudflare 日程'])
  }
  assert.ok(!requests.some(url => url.includes('access-token')))
  assert.deepEqual(errors, [])
  console.log('PASS: Cloudflare + ChatGPT (simulated providers), separate accounts, cancel/confirm merge, session revocation and both identities restoring the shared archive')
} catch (e) {
  for (const [i, context] of (browser?.contexts() || []).entries()) { const page = context.pages()[0]; if (page) { await page.screenshot({ path: resolve(output, `failure-${i}.png`) }); console.error((await page.locator('body').innerText()).slice(0, 2500)) } }
  throw e
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); globalThis.fetch = originalFetch }
