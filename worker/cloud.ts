import { validateSnapshot } from '../src/integrations/contracts'
import { CloudError, digest, IdentityConfig, provider, randomToken, startFlow, verifyIdentity } from './cloudIdentity'
import { AccountStorage, Storage } from './cloudStorage'

interface Env extends IdentityConfig {
  APP_URL: string
  ACCOUNTS: { getByName(name: string): { fetch(request: Request): Promise<Response> } }
}
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }
const failure = (error: unknown) => error instanceof CloudError
  ? Response.json({ error: error.message }, { status: error.status, headers })
  : Response.json({ error: '服务暂时不可用，请稍后重试' }, { status: 503, headers })
const maxSize = 10 * 1024 * 1024

export default {
  async fetch(request: Request, env: Env) {
    const origin = new URL(env.APP_URL).origin, { pathname } = new URL(request.url)
    const cors = { ...headers, 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' }
    if (request.method === 'GET' && pathname === '/config') {
      return Response.json({ cloudflare: !!env.CF_LOGIN_CLIENT_ID, chatgpt: !!env.OPENAI_CLIENT_ID }, { headers: cors })
    }
    const callback = request.method === 'GET' && /^\/callback\/(cloudflare|chatgpt)$/.test(pathname)
    if (!callback) {
      if (request.headers.get('Origin') !== origin) return failure(new CloudError('来源无效', 403))
      if (!['/start', '/exchange', '/read', '/save', '/bind', '/logout'].includes(pathname)) return failure(new CloudError('接口不存在', 404))
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: {
          ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type, Authorization',
          'Access-Control-Max-Age': '600',
        } })
      }
      if (request.method !== 'POST' || request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return failure(new CloudError('请求格式无效'))
    }
    let result: Response
    try { result = await env.ACCOUNTS.getByName('accounts-v1').fetch(request) }
    catch { result = failure(null) }
    if (callback) return result
    const response = new Response(result.body, result)
    for (const [name, value] of Object.entries(cors)) response.headers.set(name, value)
    return response
  },
}

async function parse(request: Request, limit: number) {
  const reader = request.body?.getReader()
  if (!reader) throw new CloudError('缺少请求内容')
  const decoder = new TextDecoder()
  let bytes = 0, json = ''
  while (true) {
    const next = await reader.read()
    if (next.done) break
    bytes += next.value.byteLength
    if (bytes > limit) { await reader.cancel(); throw new CloudError('存档过大，请先导出备份再精简日程', 413) }
    json += decoder.decode(next.value, { stream: true })
  }
  try {
    const input = JSON.parse(json + decoder.decode())
    if (input && typeof input === 'object' && !Array.isArray(input)) return input
  } catch { /* Never echo a request body or credential. */ }
  throw new CloudError('无效请求')
}
function archive(snapshot: unknown) {
  let bytes: Uint8Array
  try { bytes = new TextEncoder().encode(JSON.stringify(validateSnapshot(snapshot))) }
  catch { throw new CloudError('日程存档格式无效，未写入云端') }
  if (bytes.byteLength > maxSize) throw new CloudError('存档超过 10 MiB，未写入云端', 413)
  return bytes
}
function token(value: unknown) {
  if (typeof value !== 'string' || !/^[\w-]{43}$/.test(value)) throw new CloudError('登录凭据无效，请重新登录', 401)
  return value
}

export class CloudAccounts {
  private accounts: AccountStorage
  constructor(state: { storage: Storage }, private env: Env) { this.accounts = new AccountStorage(state.storage) }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url), path = url.pathname
    const db = this.accounts
    if (path.startsWith('/callback/')) {
      const destination = new URL(this.env.APP_URL)
      try {
        const ticket = randomToken()
        db.callback(await digest(token(url.searchParams.get('state'))), provider(path.slice(10)),
          url.searchParams.get('code') || '', await digest(ticket), url.origin)
        destination.hash = 'ts_login=' + ticket
      } catch { destination.hash = 'ts_login=cancelled' }
      return new Response(null, { status: 302, headers: { ...headers, Location: destination.href } })
    }
    try {
      const input = await parse(request, ['/save', '/bind'].includes(path) ? maxSize + 4096 : 4096)
      const bearer = request.headers.get('Authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1]
      const session = bearer ? await digest(bearer) : ''
      if (path === '/start') {
        if (input.link) db.session(session, true)
        const start = await startFlow(this.env, provider(input.provider), url.origin, token(input.challenge), input.link ? session : undefined)
        db.begin(await digest(start.state), start.flow)
        return Response.json({ url: start.url })
      }
      if (path === '/exchange') {
        const { flow, code } = db.exchange(await digest(token(input.ticket)))
        if (flow.challenge !== await digest(token(input.verifier)) || (flow.binding || '') !== session ||
            flow.provider !== input.provider || !!flow.binding !== input.link) throw new CloudError('请在发起登录的设备上继续', 403)
        const identity = await verifyIdentity(this.env, flow, code)
        const key = randomToken()
        const profile = db.authenticate(flow, identity, await digest(key))
        return Response.json({ ...profile, key })
      }
      if (path === '/logout') { db.logout(session); return Response.json({ ok: true }) }
      db.session(session)
      if (path === '/read') return Response.json(db.readSession(session))
      if (path === '/save') return Response.json(db.save(session, input.revision, archive(input.snapshot)))
      if (path === '/bind') {
        const proof = await digest(token(input.proof))
        return Response.json(db.bind(session, proof, input.revision, input.otherRevision, archive(input.snapshot)))
      }
      throw new CloudError('接口不存在', 404)
    } catch (e) { return failure(e) }
  }
}
