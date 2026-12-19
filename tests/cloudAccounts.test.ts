import assert from 'node:assert/strict'
import test from 'node:test'
import { generateKeyPair, SignJWT } from 'jose'
import { AccountStorage } from '../worker/cloudStorage'
import { digest, randomToken, startFlow, verifyIdentity, verifyOpenAI } from '../worker/cloudIdentity'
import { cloudDatabase } from './cloudDatabase'

const config = { CF_LOGIN_CLIENT_ID: 'testCF', OPENAI_CLIENT_ID: 'testOpenAI' }
const origin = 'https://sync.example'
const person = { subject: 'user01', label: 'same@example.test' }
const encode = (value: string) => new TextEncoder().encode(JSON.stringify({ value }))

test('Cloudflare login uses Workers-compatible fetch and rejects redirects at both identity endpoints', async t => {
  const { flow } = await startFlow(config, 'cloudflare', origin, randomToken())
  const calls: Request[] = []
  let redirectAt = 1
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const req = new Request(url, init)
    calls.push(req)
    if (calls.length === redirectAt) return Response.redirect('https://untrusted.example', 307)
    return Response.json({ access_token: 'simulated-token' })
  })
  await assert.rejects(verifyIdentity(config, flow, 'simulated-code'), /交换授权码/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].redirect, 'manual')
  assert.equal(calls[0].headers.get('content-type'), 'application/x-www-form-urlencoded')
  calls.length = 0
  redirectAt = 2
  await assert.rejects(verifyIdentity(config, flow, 'simulated-code'), /读取账号资料/)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].redirect, 'manual')
  assert.equal(calls[1].url, 'https://api.cloudflare.com/client/v4/user')
})

test('OIDC checks the signature, nonce, client and issuer; login states and tickets are single-use', async () => {
  const db = new AccountStorage(cloudDatabase())
  const { state, flow, url } = await startFlow(config, 'chatgpt', origin, randomToken())
  assert.equal(new URL(url).searchParams.get('code_challenge'), await digest(flow.verifier))
  assert.equal(new URL(url).searchParams.get('scope'), 'openid profile email')
  const ticket = randomToken()
  db.begin(state, flow)
  db.callback(state, 'chatgpt', 'code', ticket, origin)
  assert.throws(() => db.callback(state, 'chatgpt', 'code', ticket, origin))
  assert.equal(db.exchange(ticket).code, 'code')
  assert.throws(() => db.exchange(ticket))
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const sign = (changes = {}) => new SignJWT({ nonce: flow.nonce, aud: flow.client, iss: 'https://auth.openai.com', sub: 'stable-id', ...changes })
    .setIssuedAt().setExpirationTime('5m').setProtectedHeader({ alg: 'RS256' }).sign(privateKey)
  const key = async () => publicKey
  assert.equal((await verifyOpenAI(await sign(), flow, key)).subject, 'stable-id')
  for (const change of [{ nonce: 'wrong' }, { iss: 'https://example.test' }, { aud: 'another-app' }, { azp: 'another-app' }]) {
    await assert.rejects(verifyOpenAI(await sign(change), flow, key))
  }
  const other = await generateKeyPair('RS256')
  await assert.rejects(verifyOpenAI(await sign(), flow, async () => other.publicKey))
})

test('two verified identities never bind by email; confirmation is bound to the active session and both revisions', async () => {
  const db = new AccountStorage(cloudDatabase())
  const { flow: first, url } = await startFlow(config, 'cloudflare', origin, randomToken())
  assert.equal(new URL(url).searchParams.get('scope'), 'user-details.read')
  const second = (await startFlow(config, 'chatgpt', origin, randomToken())).flow
  const a = db.authenticate(first, person, 'a').source
  const b = db.authenticate(second, person, 'b').source
  assert.notEqual(a.account, b.account)
  const large = '🍏'.repeat(150000)
  db.save('a', 0, encode(large))
  db.save('b', 0, encode('remote'))
  assert.deepEqual(db.readSession('a').snapshot, { value: large })
  assert.throws(() => db.save('a', 0, encode('stale')), /更新/)
  db.authenticate({ ...second, binding: 'a' }, person, 'proof')
  assert.throws(() => db.bind('b', 'proof', 1, 1, encode('wrong session')), /原登录设备/)
  db.save('b', 1, encode('edited'))
  assert.throws(() => db.bind('a', 'proof', 1, 1, encode('stale')), /更新/)
  assert.equal(db.readSession('a').identities.length, 1)
  assert.deepEqual(db.readSession('b').snapshot, { value: 'edited' })
  db.authenticate({ ...second, binding: 'a' }, person, 'fresh')
  db.bind('a', 'fresh', 1, 2, encode('merged'))
  assert.throws(() => db.bind('a', 'fresh', 1, 2, encode('again')))
  assert.throws(() => db.session('b'), /已失效/)
  assert.equal(db.authenticate(second, person, 'new-b').source.account, a.account)
  assert.deepEqual(db.readSession('new-b').snapshot, { value: 'merged' })
  assert.equal(db.readSession('new-b').identities.length, 2)
  assert.throws(() => db.authenticate({ ...first, binding: 'new-b' }, { ...person, subject: 'other' }, 'other'), /替换/)
  db.logout('new-b')
  assert.throws(() => db.readSession('new-b'), /已失效/)
})

test('binding requires a recent active session', async t => {
  const db = new AccountStorage(cloudDatabase())
  const { flow } = await startFlow(config, 'cloudflare', origin, randomToken())
  db.authenticate(flow, person, 'session')
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 16 * 60000)
  assert.ok(db.session('session'))
  assert.throws(() => db.session('session', true), /重新登录/)
})
