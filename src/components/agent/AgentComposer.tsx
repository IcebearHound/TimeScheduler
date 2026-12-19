import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { AlarmClock, ArrowUp, CalendarDays, ChevronDown, Clock3, FileText, Globe, GraduationCap, HardDrive, Layers, Link2, Paperclip, Plus, Settings2, Sparkles, Square, X } from 'lucide-react'
import AgentModelPicker from '../AgentModelPicker'
import useLayoutStore from '../../stores/layoutStore'
import useUIStore from '../../stores/uiStore'
import useDismissiblePanel from '../../utils/useDismissiblePanel'
import { agentFileAccept } from '../../utils/agentFiles'
import { publicWebUrl } from '../../utils/agentWeb'
import { localTools } from '../../utils/agentLocal'
import type { AgentSession } from './useAgentSession'

type Menu = 'attachments' | 'model'
interface Props {
  session: AgentSession
  input: RefObject<HTMLTextAreaElement>
}

function Sources({ session }: { session: AgentSession }) {
  const { attachments, pages, clearPages, removeAttachment, busy } = session
  return <>
    {!!pages.length && <details className="agent-sources">
      <summary><Globe size={14} />网页来源 · {pages.length} 个<ChevronDown size={13} /></summary>
      {pages.map((page, i) => {
        let href: string | undefined
        try { href = publicWebUrl(page.url) } catch { /* Failed URLs are text only. */ }
        return <div key={i}>{href ? <a href={href} target="_blank" rel="noreferrer">{page.url}</a> : page.url}
          <p className={page.error ? 'agent-negative' : 'agent-muted'}>{page.error || (page.truncated ? '已读取前 2 万字' : '已读取正文，可继续追问')}</p>
        </div>
      })}
      <button type="button" className="agent-link" disabled={busy} onClick={clearPages}>移除网页上下文</button>
    </details>}
    {!!attachments.length && <div className="agent-attachments" aria-label="对话附件">
      {attachments.map((a, i) => <div key={i}>
        <FileText size={15} /><span className="truncate" title={a.name}>{a.name}</span>
        <button type="button" className="agent-icon-button" disabled={busy} aria-label={`移除附件：${a.name}`} onClick={() => removeAttachment(i)}><X size={14} /></button>
      </div>)}
      <p>{session.models.local ? '请切换到 AI 模型后再发送附件。' : '后续消息将继续附带这些文件，移除后停止。'}</p>
    </div>}
  </>
}

function ModelMenu({ session, open, close }: { session: AgentSession; open: boolean; close: () => void }) {
  const { active, busy, models, configure } = session
  const { configs, loading, profile, selection, local, selectProfile, changeModel, setOmitCalendar } = models
  const disabled = busy || loading
  return <div aria-label="模型与 API 选项" className="agent-model-controls agent-popover" hidden={!open}>
    <div className="agent-segments">
      <button type="button" aria-pressed={local} onClick={() => { models.useLocal(); close() }}><HardDrive size={14} />本地助手</button>
      <button type="button" aria-pressed={!local} onClick={() => {
        if (!configs.profiles.length) { close(); configure() }
        else if (local) selectProfile(profile?.id || configs.activeId || configs.profiles[0].id)
      }}><Sparkles size={14} />AI 模型</button>
    </div>
    {local && <p className="agent-muted">本地助手支持查日程、找空档和按时间添加日程，不向 AI 发送数据。</p>}
    {!!configs.profiles.length && <label className="agent-field">API 配置
      <select aria-label="API 配置" className="workspace-input" disabled={disabled}
        value={profile?.id ?? ''} onChange={e => selectProfile(e.target.value)}>
        {!profile && <option value="">请选择配置</option>}
        {configs.profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>}
    {profile && <div className="agent-model-fields" hidden={local}>
      <AgentModelPicker key={active.id + profile.id} compact disabled={disabled} provider={profile.provider} preset={profile.preset}
        {...selection} onChange={changeModel}
        savedModels={configs.profiles.filter(p => p.baseUrl === profile.baseUrl).map(p => p.model)} />
      <label className="agent-context-choice">
        <input type="checkbox" checked={!active.omitCalendar} onChange={e => setOmitCalendar(!e.target.checked)} />
        <span>附带日程<small>{active.omitCalendar
          ? '仅对话：不发送日历，也不能操作日程。'
          : '发送完整日程存档，修改前需你确认。'}</small></span>
      </label>
      <p className="agent-muted">仅附带同一模式下最近的对话，另含当前附件和网页来源。</p>
    </div>}
    <button type="button" className="agent-secondary" disabled={disabled} onClick={() => { close(); configure() }}>
      <Settings2 size={15} />管理 API 配置
    </button>
  </div>
}

export default function AgentComposer({ session, input }: Props) {
  const { active, setDraft, busy, generating, send, sendLocal, cancel, models, upload, configure, plan, page, attachments } = session
  const [menu, setMenu] = useState<Menu | null>(null)
  const [expanded, setExpanded] = useState(false)
  const files = useRef<HTMLInputElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  const add = useRef<HTMLButtonElement>(null)
  const model = useRef<HTMLButtonElement>(null)
  const visible = useUIStore(s => s.isAgentOpen)
  const close = () => setMenu(null)
  const toggle = (next: Menu) => setMenu(current => current === next ? null : next)
  useDismissiblePanel(wrapper, !!menu, () => {
    (menu === 'model' ? model : add).current?.focus({ preventScroll: true })
    close()
  })
  useEffect(() => { close() }, [page, visible, active.id, busy])
  useLayoutEffect(() => { setExpanded(false) }, [session.proposal])
  useEffect(() => {
    if (!menu) return
    const outside = (e: PointerEvent) => { if (!wrapper.current?.contains(e.target as Node)) close() }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [menu])
  useLayoutEffect(() => {
    const el = input.current
    if (!el || !visible || page !== 'chat') return
    el.style.height = 'auto'
    if (active.draft) el.style.height = el.scrollHeight + 'px'
  }, [active.draft, input, page, visible])
  const connect = () => { if (models.configs.profiles.length) toggle('model'); else configure() }
  const submit = () => {
    if (busy || models.loading) return
    if (models.local && attachments.length) { connect(); return }
    close(); void send()
  }
  const reviewing = !!session.proposal
  // Keep the composer expanded until the preview changes. Collapsing on blur
  // would move a confirmation button between pointerdown and pointerup.
  const expand = () => { close(); if (reviewing) setExpanded(true) }
  const compact = reviewing && !expanded && !active.draft && !attachments.length && !session.pages.length && !menu
  return <div ref={wrapper} className="agent-composer" data-compact={compact}>
    {menu === 'attachments' && <div className="agent-popover agent-add-menu" aria-label="添加到对话">
      <button className="agent-menu-item" onClick={() => { close(); files.current?.click() }}><Paperclip size={16} />上传文件</button>
      <button className="agent-menu-item" onClick={() => { close(); useUIStore.getState().setIsImportDialogOpen(true) }}><CalendarDays size={16} />导入课程表</button>
      <hr />
      <fieldset disabled={reviewing} aria-label="本地日程工具">
        <button className="agent-menu-item" onClick={() => { close(); plan() }}><Clock3 size={16} />找空档排自习</button>
        <button className="agent-menu-item" onClick={() => { close(); void sendLocal(localTools.today) }}><CalendarDays size={16} />查看今日日程</button>
        <button className="agent-menu-item" onClick={() => { close(); void sendLocal(localTools.deadlines) }}><AlarmClock size={16} />查看近期截止</button>
        <button className="agent-menu-item" onClick={() => { close(); void sendLocal(localTools.exams) }}><GraduationCap size={16} />{localTools.exams}</button>
        <button className="agent-menu-item" onClick={() => { close(); void sendLocal(localTools.conflicts) }}><Layers size={16} />检查日程冲突</button>
      </fieldset>
      <hr />
      <details><summary>附件与联网说明<ChevronDown size={14} /></summary>
        <p>支持文本、CSV / Excel、PDF、PNG / JPG / WebP，每个不超过 5 MB，最多 5 个。可拖入文件或粘贴图片。图片和 PDF 需要模型支持。原文件仅保留在本页。</p>
        <p>仅在明确要求阅读、浏览或总结公开网页时通过 Jina Reader 获取正文，每次最多 3 个链接。保存提交链接不会读取网页。</p>
      </details>
    </div>}
    <ModelMenu session={session} open={menu === 'model'} close={close} />
    <form className="agent-prompt-card" onSubmit={e => { e.preventDefault(); submit() }}>
      <input ref={files} aria-label="上传 Agent 附件" type="file" multiple accept={agentFileAccept} hidden disabled={busy}
        onChange={e => { const selected = Array.from(e.target.files || []); e.target.value = ''; void upload(selected) }} />
      <div className="agent-compose-scroll">
        <Sources session={session} />
        {reviewing && (active.draft.trim() || attachments.length > 0) && <p className="agent-replace-note agent-warning">发送新消息将取消未确认的预览。</p>}
        <textarea ref={input} aria-label="发送给 Agent" className="agent-prompt-input" rows={1}
          value={active.draft} onChange={e => setDraft(e.target.value)}
          placeholder={reviewing ? '输入新的要求…' : models.local ? '查日程，或输入「明天 15:00 自习」' : active.omitCalendar ? '发消息，不附带日程…' : '想查什么，或怎么安排？'}
          onFocus={expand} onClick={expand}
          onPaste={e => {
            if (!busy && e.clipboardData.files.length) { e.preventDefault(); void upload(Array.from(e.clipboardData.files)) }
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229 && !useLayoutStore.getState().isMobile) {
              e.preventDefault(); submit()
            }
          }} />
      </div>
      <div aria-label="Agent 模型与 API" className="agent-prompt-toolbar">
        <button ref={add} type="button" disabled={busy} className="agent-icon-button agent-add-button" aria-label="添加附件或导入"
          aria-expanded={menu === 'attachments'} title="附件、导入与日程工具" onClick={() => toggle('attachments')}><Plus size={20} /></button>
        <button ref={model} type="button" className="agent-model-chip" aria-expanded={menu === 'model'}
          disabled={busy || models.loading} title={models.local ? '本地助手' : `${models.profile?.name} · ${models.label}`} onClick={() => toggle('model')}>
          <span className="sr-only">选择模型与 API：</span>
          {models.local ? <HardDrive size={14} /> : <Sparkles size={14} />}<span className="truncate">{models.loading ? '加载中…' : models.label}</span><ChevronDown size={13} />
        </button>
        {generating ?
          <button key="stop" type="button" className="agent-send-button" aria-label="取消请求" title="停止生成" onClick={e => { e.preventDefault(); cancel() }}><Square size={14} fill="currentColor" /></button> :
          <button key="send" type="submit" aria-label="发送" title="发送" className="agent-send-button"
            disabled={busy || models.loading || (!active.draft.trim() && !attachments.length) || (!models.local && !models.selection.model.trim())}>
            <ArrowUp size={21} strokeWidth={2.2} />
          </button>}
      </div>
    </form>
    <div className="agent-context">
      {models.local ? <>
        <span>仅在本机处理</span>
        <button type="button" disabled={busy || models.loading} onClick={connect}><Link2 size={14} />{models.configs.profiles.length ? '切换到 AI' : '连接 AI 模型'}</button>
      </> : <button type="button" disabled={busy} onClick={() => toggle('model')} title="更改发送范围">
        <CalendarDays size={14} />{active.omitCalendar ? '仅对话 · 不附带日程' : '附带完整日程和最近对话'}<ChevronDown size={13} />
      </button>}
    </div>
  </div>
}
