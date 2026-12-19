import { useState } from 'react'
import { Check, ChevronDown, Eye, EyeOff, Globe, KeyRound, LockKeyhole, Plug, Settings2, X } from 'lucide-react'
import AgentModelPicker from './AgentModelPicker'
import { aiPresets, modelLabel, selectModel } from '../integrations/aiPresets'
import { type AIProfile, type AIProfiles, aiRelayEndpoint } from '../integrations/browserAI'
import MCPConnectionPanel from './MCPConnectionPanel'

const blank = (): AIProfile => ({
  ...aiPresets.deepseek, id: crypto.randomUUID(), name: '', preset: 'deepseek',
  apiKey: '', transport: aiRelayEndpoint ? 'relay' : 'direct',
})

interface Props {
  data: AIProfiles
  save: (value: AIProfiles, saved?: AIProfile) => Promise<void>
  onDone: () => void
  storageError: string
}

export default function AISettings({ data, save, onDone, storageError }: Props) {
  const [form, setForm] = useState(blank)
  const [key, setKey] = useState('')
  const [show, setShow] = useState(false)
  const [editing, setEditing] = useState(!data.profiles.length)
  const [deleting, setDeleting] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [showMCP, setShowMCP] = useState(false)
  const [readerKey, setReaderKey] = useState('')
  const stored = data.profiles.find(p => p.id === form.id)
  const keepKey = stored && stored.baseUrl === form.baseUrl && stored.provider === form.provider
  const hasProfiles = !!data.profiles.length
  const edit = (p: AIProfile) => {
    setForm({ ...p, apiKey: '' }); setKey(''); setShow(false); setEditing(true)
    setError(''); setMessage(''); setDeleting(undefined)
  }
  const run = async (fn: () => Promise<void>) => {
    if (busy || storageError) return
    setBusy(true); setMessage(''); setError('')
    try { await fn() }
    catch (e) { setError(e instanceof Error ? e.message : '配置未保存，请检查输入。') }
    finally { setBusy(false) }
  }
  const saveProfile = () => run(async () => {
    if (!form.model.trim()) throw new Error('请选择模型或填写模型名称')
    if (!form.baseUrl.trim() || !URL.canParse(form.baseUrl.trim())) throw new Error('请填写有效的 API 基础地址')
    const apiKey = key.trim() || (keepKey ? stored.apiKey : '')
    if (!apiKey) throw new Error('请填写 API Key')
    const profile = {
      ...form, baseUrl: form.baseUrl.trim(), apiKey,
      name: form.name.trim() || aiPresets[form.preset]?.label || '自定义配置',
      ...selectModel(form.provider, form.model.trim(), form.reasoningEffort),
    }
    const profiles = stored ? data.profiles.map(p => p.id === form.id ? profile : p) : [...data.profiles, profile]
    await save({ ...data, profiles, activeId: profile.id }, profile)
    setForm(blank()); setKey(''); setShow(false); setEditing(false); setMessage('已加密保存，可继续对话')
  })
  const remove = (id: string) => run(async () => {
    const profiles = data.profiles.filter(p => p.id !== id)
    await save({ ...data, profiles, activeId: data.activeId === id ? profiles[0]?.id || '' : data.activeId })
    if (form.id === id || !profiles.length) { setForm(blank()); setKey(''); setShow(false); setEditing(!profiles.length) }
    setDeleting(undefined)
  })
  return <section id="ai-settings" aria-labelledby="ai-settings-heading" className="agent-page-body">
    <div className="agent-page-heading">
      <h3 id="ai-settings-heading">API 配置</h3>
      {hasProfiles && <button className="agent-link" disabled={busy} onClick={() => edit(blank())}>＋ 添加 API Key</button>}
    </div>
    <p className="agent-settings-note"><LockKeyhole size={14} />密钥仅在此浏览器加密保存。</p>
    {hasProfiles && <div className="agent-profiles">{data.profiles.map(p => <div key={p.id}>
      <div className="agent-profile">
        <span><strong>{p.name}</strong>{p.id === data.activeId && <b>默认</b>}<small>{modelLabel(p.provider, p)}</small></span>
        <button disabled={busy} className="agent-link" onClick={() => edit(p)}>编辑</button>
        <button disabled={busy} className="agent-link agent-negative" onClick={() => setDeleting(p.id)}>删除</button>
      </div>
      {deleting === p.id && <div className="agent-confirm-delete">
        <p>删除「{p.name}」和保存在本机的密钥？</p>
        <button className="agent-danger" disabled={busy} onClick={() => void remove(p.id)}>确认删除配置</button>
        <button className="agent-secondary" onClick={() => setDeleting(undefined)}>取消</button>
      </div>}
    </div>)}</div>}
    {editing && <form className="agent-profile-editor" onSubmit={e => { e.preventDefault(); void saveProfile() }}>
      {hasProfiles && <div className="agent-page-heading"><strong>{stored ? '编辑配置' : '添加配置'}</strong>
        <button type="button" className="agent-icon-button" aria-label="取消编辑配置" onClick={() => { setEditing(false); setKey(''); setShow(false) }}><X size={15} /></button>
      </div>}
      <fieldset disabled={busy || !!storageError}>
        <label className="agent-field">AI 服务商
          <select className="workspace-input" value={form.preset} onChange={e => {
            const preset = e.target.value
            setForm({ ...form, ...(aiPresets[preset] || { provider: 'openai', baseUrl: '', model: '' }), preset,
              reasoningEffort: undefined, apiKey: '', transport: preset === 'custom' ? 'direct' : aiRelayEndpoint ? 'relay' : 'direct' })
            setKey(''); setShow(false); setError('')
          }}>
            {Object.entries(aiPresets).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
            <option value="custom">自定义兼容 API</option>
          </select>
        </label>
        <label className="agent-field" htmlFor="agent-secret">API Key</label>
        <div className="agent-secret">
          <KeyRound size={15} />
          <input id="agent-secret" type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false} className="workspace-input"
            maxLength={5000} value={key} placeholder={keepKey ? '已加密保存，留空保留' : '粘贴 API Key'} onChange={e => setKey(e.target.value)} />
          <button type="button" className="agent-icon-button" aria-label={show ? '隐藏密钥' : '显示密钥'} onClick={() => setShow(!show)}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        <div className="agent-model-fields">
          <AgentModelPicker key={form.id + form.preset + form.provider} preset={form.preset} provider={form.provider}
            model={form.model} reasoningEffort={form.reasoningEffort} onChange={selection => setForm({ ...form, ...selection })} />
        </div>
        <label className="agent-field">配置名称
          <input className="workspace-input" placeholder="选填，默认为服务商名称" maxLength={80} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
        </label>
        <details className="agent-advanced" key={form.preset} open={form.preset === 'custom' ? true : undefined}>
          <summary><Settings2 size={15} />高级连接设置<ChevronDown size={14} /></summary>
          <label className="agent-field">协议
            <select disabled={form.preset !== 'custom'} className="workspace-input" value={form.provider}
              onChange={e => setForm({ ...form, provider: e.target.value as AIProfile['provider'], reasoningEffort: undefined })}>
              <option value="openai">OpenAI 兼容</option><option value="anthropic">Anthropic</option><option value="gemini">Gemini</option>
            </select>
          </label>
          <label className="agent-field">API 基础地址
            <input disabled={form.preset !== 'custom'} className="workspace-input" value={form.baseUrl} onChange={e => setForm({ ...form, baseUrl: e.target.value })} />
          </label>
          <label className="agent-field">连接方式
            <select className="workspace-input" value={form.transport} onChange={e => setForm({ ...form, transport: e.target.value as AIProfile['transport'] })}>
              <option value="direct">浏览器直连</option>{aiRelayEndpoint && form.preset !== 'custom' && <option value="relay">网站转发</option>}
            </select>
          </label>
        </details>
        <button className="agent-primary" type="submit">{busy ? '保存中…' : '保存配置'}</button>
      </fieldset>
    </form>}
    {error && <p role="alert" className="agent-negative">{error}</p>}
    {message && <p className="agent-success" role="status"><Check size={15} />{message}</p>}
    {hasProfiles && <button className="agent-primary agent-finish" disabled={busy} onClick={onDone}>完成配置</button>}
    <details className="agent-connection">
      <summary><Globe size={16} />网页读取服务<ChevronDown size={15} /></summary>
      <p className="agent-muted">明确要求阅读或总结网页时，链接会发给 Jina Reader，正文交给所选模型。保存提交链接不会读取网页。匿名访问受限时可单独配置密钥。</p>
      <label className="agent-field">Jina Reader Key
        <input type="password" autoComplete="off" className="workspace-input" value={readerKey}
          placeholder={data.readerApiKey ? '已加密保存，留空保留' : '选填'} onChange={e => setReaderKey(e.target.value)} />
      </label>
      <div className="agent-actions">
        <button disabled={busy || !!storageError || !readerKey.trim()} className="agent-secondary" onClick={() => void run(async () => {
          await save({ ...data, readerApiKey: readerKey.trim() }); setReaderKey(''); setMessage('网页读取密钥已加密保存')
        })}>保存网页密钥</button>
        {data.readerApiKey && <button disabled={busy || !!storageError} className="agent-secondary" onClick={() => void run(async () => {
          await save({ ...data, readerApiKey: undefined }); setReaderKey(''); setMessage('网页读取密钥已移除')
        })}>移除网页密钥</button>}
      </div>
    </details>
    <details className="agent-connection" onToggle={e => setShowMCP(e.currentTarget.open)}>
      <summary><Plug size={16} />外部 MCP 连接<ChevronDown size={15} /></summary>
      {showMCP && <MCPConnectionPanel />}
    </details>
  </section>
}
