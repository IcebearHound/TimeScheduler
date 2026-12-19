import { base64url, createRemoteJWKSet, jwtVerify } from 'jose'

export type Provider = 'cloudflare' | 'chatgpt'
export interface IdentityConfig {
  CF_LOGIN_CLIENT_ID?: string
  CF_LOGIN_CLIENT_SECRET?: string
  OPENAI_CLIENT_ID?: string
  OPENAI_CLIENT_SECRET?: string
}
export class CloudError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}
export function provider(value: unknown): Provider {
  if (value !== 'cloudflare' && value !== 'chatgpt') throw new CloudError('未知登录方式')
  return value
}
export const randomToken = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)))
export const digest = async (value: string) => base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
export interface Flow {
  provider: Provider
  client: string
  redirect: string
  nonce: string
  verifier: string
  challenge: string
  binding?: string
}

const issuer = 'https://auth.openai.com'
const openaiKeys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks.json'))
function client(env: IdentityConfig, id: Provider) {
  const config = id === 'chatgpt' ? {
    clientId: env.OPENAI_CLIENT_ID, secret: env.OPENAI_CLIENT_SECRET,
    authorization: issuer + '/api/accounts/authorize', token: issuer + '/api/accounts/oauth/token',
    scope: 'openid profile email',
  } : {
    clientId: env.CF_LOGIN_CLIENT_ID, secret: env.CF_LOGIN_CLIENT_SECRET,
    authorization: 'https://dash.cloudflare.com/oauth2/auth', token: 'https://dash.cloudflare.com/oauth2/token',
    scope: 'user-details.read',
  }
  if (!config.clientId) throw new CloudError('此登录方式还未完成平台注册', 503)
  return { ...config, clientId: config.clientId }
}

export async function startFlow(env: IdentityConfig, id: Provider, origin: string, challenge: string, binding?: string) {
  if (!/^[\w-]{43}$/.test(challenge)) throw new CloudError('无效的设备验证参数')
  const config = client(env, id)
  const state = randomToken()
  const flow: Flow = {
    provider: id, client: config.clientId, redirect: origin + '/callback/' + id, nonce: randomToken(),
    verifier: randomToken(), challenge, binding,
  }
  const query = new URLSearchParams({
    client_id: flow.client, redirect_uri: flow.redirect, response_type: 'code', scope: config.scope,
    state, code_challenge: await digest(flow.verifier), code_challenge_method: 'S256',
  })
  if (id === 'chatgpt') query.set('nonce', flow.nonce)
  return { state, flow, url: config.authorization + '?' + query }
}

export async function verifyOpenAI(token: string, flow: Flow, keys: Parameters<typeof jwtVerify>[1] = openaiKeys) {
  const { payload } = await jwtVerify(token, keys, {
    issuer, audience: flow.client, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
    maxTokenAge: 600, clockTolerance: 30,
  })
  if (payload.nonce !== flow.nonce || !payload.sub || typeof payload.sub !== 'string' ||
      (payload.azp !== undefined && payload.azp !== flow.client) ||
      (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== flow.client)) {
    throw new CloudError('ChatGPT 身份校验失败')
  }
  return { subject: payload.sub, label: typeof payload.email === 'string' && payload.email_verified === true ? payload.email : 'ChatGPT · ' + payload.sub.slice(-6) }
}

export async function verifyIdentity(env: IdentityConfig, flow: Flow, code: string) {
  const config = client(env, flow.provider)
  if (config.clientId !== flow.client) throw new CloudError('登录配置已更新，请重新登录')
  const body = new URLSearchParams({
    grant_type: 'authorization_code', code, client_id: flow.client, redirect_uri: flow.redirect, code_verifier: flow.verifier,
  })
  if (config.secret) body.set('client_secret', config.secret)
  // With this Worker's compatibility date, redirect: 'error' throws before fetch.
  // Never forward the code or bearer token: reject every 3xx via response.ok.
  const options = { redirect: 'manual', signal: AbortSignal.timeout(15000) } as const
  const platform = flow.provider === 'cloudflare' ? 'Cloudflare' : 'ChatGPT'
  let step = '交换授权码'
  try {
    const response = await fetch(config.token, {
      ...options, method: 'POST', body,
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    })
    if (!response.ok) throw Error()
    const result = await response.json() as { access_token?: string; id_token?: string }
    if (flow.provider === 'chatgpt') {
      if (!result.id_token) throw Error()
      step = '验证登录身份'
      return await verifyOpenAI(result.id_token, flow)
    }
    if (!result.access_token) throw Error()
    step = '读取账号资料'
    const user = await fetch('https://api.cloudflare.com/client/v4/user', {
      ...options, headers: { Authorization: 'Bearer ' + result.access_token, Accept: 'application/json' },
    })
    if (!user.ok) throw Error()
    const data = await user.json() as { success: boolean; result?: { id: string; email?: string } }
    if (!data.success || typeof data.result?.id !== 'string' || !data.result.id) throw Error()
    return { subject: data.result.id, label: data.result.email || 'Cloudflare · ' + data.result.id.slice(-6) }
  } catch {
    throw new CloudError(platform + ' 登录失败：无法' + step + '，请重新登录或检查应用权限', 401)
  }
}
