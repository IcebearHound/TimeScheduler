import { modelLabel, selectModel, type ModelSelection } from '../integrations/aiPresets'
import AgentModelPicker from './AgentModelPicker'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import useAgentHistory, { AgentMessage } from '../stores/agentHistoryStore'
import AgentChoices from './AgentChoices'
import { extractAgentChoices } from '../integrations/agentChoices'
import AISettings from './AISettings'
import AgentHistoryPanel from './AgentHistoryPanel'
import useDismissiblePanel from '../utils/useDismissiblePanel'
import { applyActions, captureArchive } from '../integrations/archive'
import { AgentReply } from '../integrations/ai'
import { Snapshot } from '../integrations/contracts'
import { AIProfile, AIProfiles, loadAIProfiles, requestBrowserAgent, saveAIProfiles } from '../integrations/browserAI'
import useUIStore from '../stores/uiStore'
import useLayoutStore from '../stores/layoutStore'
import { navigateToEvent } from '../utils/navigation'
import { Paperclip, FileText, X, Download, Globe, History, Plus, ArrowUp, ArrowLeft, ChevronDown, Settings2, Square, Info } from 'lucide-react'
import { AgentAttachment, attachmentsSchema } from '../integrations/attachments'
import { agentFileAccept, readAgentFile } from '../utils/agentFiles'
import { AgentWebPage } from '../integrations/agentArtifacts'
import { requestedWebLinks, readAgentWebPage, publicWebUrl } from '../utils/agentWeb'
import { downloadAgentFile } from '../utils/agentDownloads'

const useConversation = create<{ models: Record<string, { defaults: ModelSelection; selection: ModelSelection }>; attachments: AgentAttachment[]; webPages: AgentWebPage[]; proposal: (AgentReply & { revision: string; snapshot: Snapshot }) | null }>(() => ({ models: {}, attachments: [], webPages: [], proposal: null }))
function chosenModel(profile: AIProfile): ModelSelection {
  const saved = useConversation.getState().models[profile.id]
  if (saved && saved.defaults.model === profile.model && saved.defaults.reasoningEffort === profile.reasoningEffort) return saved.selection
  return selectModel(profile.provider, profile.model, profile.reasoningEffort)
}

export default function IntegrationPanel() {
  const { proposal, attachments, webPages } = useConversation()
  const history = useAgentHistory()
  const active = history.threads.find(t => t.id === history.activeId)!
  const messages = active.messages, instruction = active.draft
  const setInstruction = (draft: string) => history.updateThread(active.id, { draft })
  const [historyOpen, setHistoryOpen] = useState(false), [configOpen, setConfigOpen] = useState(false)
  const [composerMenu, setComposerMenu] = useState<'attachments' | 'model' | null>(null)
  const switchThread = (id?: string) => {
    const nextId = id || history.createThread()
    if (nextId === active.id) { setHistoryOpen(false); return }
    if (id) history.selectThread(id)
    useConversation.setState({ attachments: [], webPages: [], proposal: null }); setError(''); setHistoryOpen(false); setComposerMenu(null)
  }
  const [configs, setConfigs] = useState<AIProfiles>({ profiles: [], activeId: '' })
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [requestStage, setRequestStage] = useState('正在处理…')
  const fileInput = useRef<HTMLInputElement>(null)
  const extras = useRef<HTMLDivElement>(null)
  const settingsView = useRef<HTMLDivElement>(null)
  const promptInput = useRef<HTMLTextAreaElement>(null)
  const focusPromptAfterConfiguration = useRef(false)
  const conversationVisible = !historyOpen && !configOpen
  const closeConfiguration = () => {
    focusPromptAfterConfiguration.current = true
    setConfigOpen(false)
  }
  useLayoutEffect(() => {
    if (!conversationVisible || !focusPromptAfterConfiguration.current) return
    focusPromptAfterConfiguration.current = false
    promptInput.current?.focus({ preventScroll: true })
  }, [conversationVisible])
  useDismissiblePanel(extras, conversationVisible && !!composerMenu, () => setComposerMenu(null))
  useDismissiblePanel(settingsView, configOpen && !historyOpen, closeConfiguration)
  const controller = useRef<AbortController | null>(null), alive = useRef(true), bottom = useRef<HTMLDivElement>(null)
  const configure = () => { setConfigOpen(true); setHistoryOpen(false); setComposerMenu(null) }
  useEffect(() => {
    alive.current = true
    let canceled = false
    const load = (restore = true) => { void loadAIProfiles().then(value => {
      if (!alive.current || canceled) return
      const current = useAgentHistory.getState().threads.find(t => t.id === active.id)!
      const selected = value.profiles.find(p => p.id === (restore ? current.profileId || value.activeId : value.activeId)) || value.profiles[0]
      setConfigs({ ...value, activeId: selected?.id || '' })
      const selection = !selected ? { model: '', reasoningEffort: undefined }
        : restore && current.profileId === selected.id && current.model
          ? selectModel(selected.provider, current.model, current.reasoningEffort ?? selected.reasoningEffort)
          : chosenModel(selected)
      history.updateThread(active.id, { profileId: selected?.id, ...selection })
      if (!value.profiles.length) configure()
    }).catch(e => { if (alive.current && !canceled) setError(e.message) }).finally(() => { if (alive.current && !canceled) setLoading(false) }) }
    const reload = () => load(false)
    setLoading(true); load(); window.addEventListener('ai-profiles-changed', reload)
    return () => { canceled = true; alive.current = false; controller.current?.abort(); window.removeEventListener('ai-profiles-changed', reload) }
  }, [active.id])
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [messages, proposal, busy])
  const jump = (id: string) => { navigateToEvent(id); useUIStore.getState().setRightPanelExpanded(false); if (useLayoutStore.getState().isMobile) { useUIStore.getState().setIsRightPanelOpen(false); useUIStore.getState().setIsAgentOpen(false) } }
  const activeProfile = configs.profiles.find(p => p.id === configs.activeId) || configs.profiles[0]
  const { model, reasoningEffort } = selectModel(activeProfile?.provider, active.model ?? '', active.reasoningEffort)
  const displayModel = modelLabel(activeProfile?.provider, { model, reasoningEffort }) || '选择模型'
  const switchProfile = (activeId: string) => {
    const selected = configs.profiles.find(p => p.id === activeId)
    if (!selected) return
    const next = { ...configs, activeId }
    setConfigs(next)
    history.updateThread(active.id, { profileId: activeId, ...chosenModel(selected) })
    void saveAIProfiles(next).catch(e => setError(e.message))
  }
  const changeModel = (selection: ModelSelection) => {
    if (!activeProfile) return
    history.updateThread(active.id, selection)
    const defaults = { model: activeProfile.model, reasoningEffort: activeProfile.reasoningEffort }
    useConversation.setState(state => ({ models: { ...state.models, [activeProfile.id]: { defaults, selection } } }))
  }
  const append = (message: AgentMessage) => history.append(active.id, message)
  const upload = async (files: File[]) => {
    if (!files.length || busy || reading) return
    setReading(true); setError('')
    try {
      const retained = attachments.filter(a => !files.some(f => f.name === a.name))
      if (retained.length + files.length > 5) throw new Error('最多附带 5 个文件，请先移除部分附件')
      const parsed = await Promise.all(files.map(readAgentFile))
      const checked = attachmentsSchema.safeParse([...retained, ...parsed])
      if (!checked.success) throw new Error(checked.error.issues[0]?.message || '附件过大，请分批发送')
      if (alive.current) useConversation.setState({ attachments: checked.data })
    } catch (e) { if (alive.current) setError(e instanceof Error ? e.message : '文件读取失败') }
    finally { if (alive.current) setReading(false) }
  }
  const send = async (answer?: string) => {
    const prompt = answer ?? instruction
    const profile = configs.profiles.find(p => p.id === configs.activeId) || configs.profiles[0]
    if (!profile) { configure(); return }
    if ((!prompt.trim() && !attachments.length) || busy || reading || loading || !model.trim()) return
    const text = prompt.trim() || '请先概述附件内容，再询问我希望如何处理。', history = messages.slice(-12).map(({ generatedFiles, ...m }) => ({ ...m, ...(generatedFiles?.length ? { generatedFileNames: generatedFiles.map(f => f.name) } : {}) }))
    const links = requestedWebLinks(text)
    if (links.length > 3) { setError('每次最多读取 3 个网页链接，请分批发送'); return }
    setInstruction(''); setBusy(true); setError(''); useConversation.setState({ proposal: null }); append({ role: 'user', text, files: attachments.map(a => a.name) })
    const request = new AbortController(); controller.current = request
    const timer = setTimeout(() => request.abort(), reasoningEffort ? 180000 : 90000)
    try {
      let pages = webPages
      if (links.length) {
        setRequestStage('正在读取网页…')
        pages = await Promise.all(links.map(url => readAgentWebPage(url, request.signal, configs.readerApiKey)))
        if (!alive.current || request.signal.aborted) return
        useConversation.setState({ webPages: pages })
      }
      setRequestStage('Agent 正在处理…')
      const snapshot = captureArchive()
      const result = await requestBrowserAgent({ ...profile, model: model.trim(), reasoningEffort }, JSON.stringify({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, localTime: new Date().toString(), conversation: history, instruction: text }), snapshot, request.signal, attachments, pages)
      if (!alive.current || request.signal.aborted) return
      const reply = extractAgentChoices(result.message + (result.question ? '\n\n' + result.question : ''), result.choices)
      append({ role: 'assistant', text: reply.text, choices: reply.choices, ids: result.eventIds, generatedFiles: result.files })
      if (result.intent === 'edit') {
        useConversation.setState({ proposal: { ...result, snapshot } })
        const archive = captureArchive()
        const action = result.actions.find(a => a.op !== 'create_chain')
        const target = action?.op === 'update_event' || action?.op === 'delete_event'
          ? archive.events.find(e => e.id === action.id)
          : action?.op === 'set_course_task_rules' ? archive.events.find(e => e.chainId === action.id) : undefined
        // Keep the confirmation panel open, including on mobile.
        if (target) navigateToEvent(target.id)
        else if (action?.op === 'create_event') useUIStore.getState().setCurrentDate(new Date(action.event.startTime))
        else if (result.eventIds[0]) navigateToEvent(result.eventIds[0])
      }
      if (result.intent === 'query' && result.eventIds.length) jump(result.eventIds[0])
      if (result.intent === 'import') useUIStore.getState().setIsImportDialogOpen(true)
    } catch (e) { if (alive.current) { setError(e instanceof Error ? e.message : '请求失败'); setInstruction(text) } }
    finally { clearTimeout(timer); controller.current = null; if (alive.current) setBusy(false) }
  }
  return <div className="flex h-full min-h-0 flex-col">
    <div className="agent-thread-bar">
      <span className="min-w-0 flex-1 truncate text-sm" title={active.title}>{historyOpen ? '历史对话' : active.title}</span>
      <button className="agent-icon-button" disabled={busy || reading || (!messages.length && !instruction.trim())} aria-label="新建对话" title={!messages.length && !instruction.trim() ? '当前已是空白对话' : '新建对话'} onClick={() => switchThread()}><Plus size={17} /></button>
      <button className="agent-icon-button" disabled={busy || reading} aria-label="历史对话" title={historyOpen ? '返回对话' : '历史对话'} aria-expanded={historyOpen} onClick={() => { setHistoryOpen(!historyOpen); setComposerMenu(null) }}><History size={17} /></button>
    </div>
    {history.storageError && <p role="alert" className="px-3 text-xs text-rose-600">{history.storageError}</p>}
    {historyOpen && <AgentHistoryPanel threads={history.threads} activeId={active.id} onSelect={switchThread} onRename={history.renameThread} onClose={() => setHistoryOpen(false)} onDelete={id => { history.deleteThread(id); if (id === active.id) useConversation.setState({ attachments: [], webPages: [], proposal: null }) }} />}
    <div className={(conversationVisible ? "" : "hidden ") + "min-h-0 flex-1 space-y-3 overflow-y-auto p-3"} aria-label="Agent 对话" aria-live="polite">
      {!messages.length && <div className="space-y-3 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800"><p>查询日程、安排事件，或导入课程表。</p><p className="text-xs text-slate-500">查询先给结果再追问；创建或编辑缺少关键信息时会先询问。修改经预览确认后写入，可撤销。</p></div>}
      {messages.map((m, i) => <div key={i} className={`rounded-xl p-3 text-sm ${m.role === 'user' ? 'ml-5 bg-indigo-50 dark:bg-indigo-950' : 'mr-2 bg-slate-50 dark:bg-slate-800'}`}><p className="mb-1 text-xs text-slate-400">{m.role === 'user' ? '你' : 'Agent'}</p><p className="whitespace-pre-wrap break-words">{m.text}</p>{m.role === 'assistant' && !!m.choices?.length && <AgentChoices key={`${active.id}-${i}`} choices={m.choices} disabled={busy || reading || loading || i !== messages.length - 1} onReply={text => void send(text)} />}{m.files?.map((name, index) => <span key={index} className="mt-2 flex items-center gap-1 text-xs text-slate-500"><FileText size={13} className="shrink-0" /><span className="break-all">{name}</span></span>)}{m.generatedFiles?.map((file, index) => <button key={index} className="workspace-button mt-2 flex w-full items-center gap-2 text-left" onClick={() => { try { downloadAgentFile(file) } catch { setError('文件生成失败，请让 Agent 重新生成') } }}><Download size={16} className="shrink-0" /><span className="min-w-0 break-all">下载 {file.name}</span></button>)}{m.ids?.map(id => <button key={id} className="workspace-button mt-2 w-full text-left" onClick={() => jump(id)}>定位：{captureArchive().events.find(e => e.id === id)?.name || '事件已删除'}</button>)}</div>)}
      {proposal && <div className="space-y-2 rounded-xl border p-3 dark:border-slate-700"><h4 className="text-sm font-semibold">即将应用 {proposal.actions.length} 项操作</h4>{proposal.actions.map((a, i) => <details key={i} className="text-xs"><summary className="cursor-pointer py-1">{a.op === 'create_event' ? `新增：${a.event.name}` : a.op === 'create_chain' ? `新建事件链：${a.chain.name}` : a.op === 'set_course_task_rules' ? `编号与跳过规则：${captureArchive().eventChains.find(c => c.id === a.id)?.name || a.id}` : `${a.op === 'delete_event' ? '删除' : '修改'}：${captureArchive().events.find(e => e.id === a.id)?.name || a.id}`}</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify(a, null, 2)}</pre></details>)}<div className="flex flex-wrap gap-2"><button disabled={busy} className="workspace-button primary" onClick={async () => {
        setBusy(true); setError('')
        try {
          const before = captureArchive(), result = await applyActions(proposal.actions, proposal.revision, proposal.snapshot)
          const target = result.snapshot.events.find(e => !before.events.some(v => v.id === e.id)) || result.snapshot.events.find(e => proposal.actions.some(a => a.op === 'update_event' && a.id === e.id))
          useConversation.setState({ proposal: null }); append({ role: 'assistant', text: '已应用到日程，可整体撤销。', ids: target ? [target.id] : [] }); if (target) jump(target.id)
        } catch (e) { setError(e instanceof Error ? e.message : '应用失败') } finally { setBusy(false) }
      }}>确认应用到存档</button><button disabled={busy} className="workspace-button" onClick={() => useConversation.setState({ proposal: null })}>取消预览</button></div></div>}
      {busy && <p role="status" className="text-sm text-slate-500">{requestStage}</p>}{error && <p role="alert" className="break-words text-sm text-rose-600">{error}</p>}<div ref={bottom} />
    </div>
    {configOpen && <div ref={settingsView} className={historyOpen ? 'hidden' : 'agent-settings-view'}>
      <div className="agent-settings-bar"><button type="button" className="agent-settings-back" aria-label="关闭 API 配置，返回对话" onClick={closeConfiguration}><ArrowLeft size={16} aria-hidden="true" />返回对话</button></div>
      <div className="agent-settings-scroll"><AISettings onDone={closeConfiguration} /></div>
    </div>}
    <div className={"agent-composer " + (conversationVisible ? "" : "hidden")}><form className="agent-prompt-card" onSubmit={e => { e.preventDefault(); void send() }}>
      <input ref={fileInput} aria-label="上传 Agent 附件" type="file" multiple accept={agentFileAccept} className="hidden" disabled={busy || reading} onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ''; void upload(files) }} />
      {webPages.length > 0 && <details className="text-xs"><summary className="cursor-pointer text-slate-500">网页来源 · {webPages.length} 个</summary><div className="max-h-24 space-y-2 overflow-y-auto py-2">{webPages.map((page, i) => <div key={i} className="break-all"><Globe size={12} className="mr-1 inline" />{(() => { try { const url = publicWebUrl(page.url); return <a href={url} target="_blank" rel="noreferrer" className="text-indigo-500 underline">{page.url}</a> } catch { return <span>{page.url}</span> } })()}<p className={page.error ? 'text-rose-500' : 'text-slate-500'}>{page.error || (page.truncated ? '已读取部分正文（前 2 万字）' : '已读取正文，可继续追问')}</p></div>)}<button type="button" disabled={busy} className="workspace-button" onClick={() => useConversation.setState({ webPages: [] })}>移除网页上下文</button></div></details>}
      {attachments.length > 0 && <div aria-label="对话附件" className="max-h-32 space-y-1 overflow-y-auto">{attachments.map((a, i) => <div key={i} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 text-xs dark:bg-slate-800"><FileText size={14} className="shrink-0 text-indigo-500" /><span className="min-w-0 flex-1 truncate" title={a.name}>{a.name}</span><button type="button" className="todo-icon-button" disabled={busy || reading} aria-label={`移除附件：${a.name}`} onClick={() => useConversation.setState({ attachments: attachments.filter((_, index) => index !== i) })}><X size={14} /></button></div>)}<p className="text-[10px] text-slate-500">附件随后续消息一起发送，移除后停止附带。</p></div>}
      {reading && <p role="status" className="text-xs text-slate-500">正在读取附件…</p>}
      <textarea ref={promptInput} aria-label="发送给 Agent" className="agent-prompt-input" rows={3} value={instruction} onChange={e => setInstruction(e.target.value)} placeholder="询问日程，或描述你的安排…" onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229 && !useLayoutStore.getState().isMobile) { e.preventDefault(); void send() } }} />
      <div aria-label="Agent 模型与 API" className="agent-prompt-toolbar">
        <button type="button" disabled={busy || reading} className="agent-icon-button agent-add-button" aria-label="添加附件或导入" aria-expanded={composerMenu === 'attachments'} title="添加附件或导入" onClick={() => { setComposerMenu(composerMenu === 'attachments' ? null : 'attachments'); setConfigOpen(false) }}><Plus size={22} /></button>
        <div className="min-w-0 flex-1" />
        <button type="button" className="agent-model-chip" aria-label="选择模型与 API" aria-expanded={composerMenu === 'model'} disabled={busy || reading || loading} title={`${activeProfile?.name || '尚未配置 API'} · ${displayModel}`} onClick={() => { setComposerMenu(composerMenu === 'model' ? null : 'model'); setConfigOpen(false) }}><span className="truncate">{loading ? '加载中…' : displayModel}</span><ChevronDown size={13} className="shrink-0 text-slate-400" /></button>
        {busy ? <button key="stop" type="button" className="agent-send-button" aria-label="取消请求" title="停止生成" onClick={e => { e.preventDefault(); controller.current?.abort() }}><Square size={15} fill="currentColor" /></button> : <button key="send" type="submit" aria-label="发送" title="发送" disabled={reading || loading || (!instruction.trim() && !attachments.length) || !model.trim()} className="agent-send-button"><ArrowUp size={21} /></button>}
      </div>
    </form>
    <div ref={extras} className="relative z-50">
    {composerMenu === 'attachments' && <div aria-label="添加到对话" className="agent-composer-options"><button type="button" disabled={busy || reading} className="task-menu-item" onClick={() => { fileInput.current?.click(); setComposerMenu(null) }}><Paperclip size={15} />上传文件</button><button type="button" disabled={busy} className="task-menu-item" onClick={() => { setComposerMenu(null); useUIStore.getState().setIsImportDialogOpen(true) }}><FileText size={15} />导入课程表</button><details className="p-2 text-[11px] text-slate-500"><summary className="flex cursor-pointer items-center gap-2"><Info size={14} />附件与联网说明</summary><p className="pt-2 leading-relaxed">支持文本、CSV / Excel、PDF、PNG / JPG / WebP；每个 ≤5 MB，最多 5 个。图片和 PDF 需要所选模型支持。仅在明确要求读取、浏览或总结网页时通过 Jina Reader 获取正文，最多 3 个；填写或保存提交链接不会读取网页。发送会将附件、日程与最近对话提交给所选 AI 服务；附件仅保留在当前页面。</p></details></div>}
    <div aria-label="模型与 API 选项" className="agent-model-controls agent-composer-options text-xs" style={{ display: composerMenu === 'model' ? 'grid' : 'none' }}>
      <label className={activeProfile?.preset === 'openai' ? 'col-span-full' : 'block'}>API 配置
        <select aria-label="API 配置" className="workspace-input" disabled={busy || loading} value={configs.activeId} onChange={e => switchProfile(e.target.value)}>
          {!configs.profiles.length && <option value="">尚未配置</option>}
          {configs.profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <AgentModelPicker key={active.id + configs.activeId} compact disabled={busy || loading || !activeProfile} provider={activeProfile?.provider} preset={activeProfile?.preset}
        model={model} reasoningEffort={reasoningEffort} onChange={changeModel}
        savedModels={configs.profiles.filter(p => p.baseUrl === activeProfile?.baseUrl).map(p => p.model)} />

      <button type="button" className="agent-config-button" disabled={busy || reading} onClick={configure}><Settings2 size={14} />管理 API 配置</button>
    </div>
    </div>
    </div>
  </div>
}
