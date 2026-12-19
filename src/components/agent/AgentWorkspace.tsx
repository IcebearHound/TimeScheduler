import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowLeft, History, Loader2, Paperclip, Plus, X } from 'lucide-react'
import useUIStore from '../../stores/uiStore'
import useDismissiblePanel from '../../utils/useDismissiblePanel'
import AgentHistoryPanel from '../AgentHistoryPanel'
import AISettings from '../AISettings'
import AgentHome from './AgentHome'
import AgentMessages from './AgentMessages'
import AgentPlanner from './AgentPlanner'
import AgentComposer from './AgentComposer'
import AgentReview from './AgentReview'
import { useAgentSession, type AgentSession } from './useAgentSession'

function Feedback({ session }: { session: AgentSession }) {
  const { error, busy, clearError, configure, send } = session
  if (!error) return null
  return <div role="alert" className="agent-error">
    <div><p>{error.message}</p>
      {error.retry && <button className="agent-link" disabled={busy} onClick={() => void send(error.retry)}>重试</button>}
      {error.configure && <button className="agent-link" disabled={busy} onClick={() => { clearError(); configure() }}>检查 API 配置</button>}
    </div>
    <button className="agent-icon-button" aria-label="关闭提示" onClick={clearError}><X size={15} /></button>
  </div>
}

export default function AgentWorkspace({ toolbar }: { toolbar: HTMLDivElement | null }) {
  const session = useAgentSession()
  const { active, history, models, page, chat, busy, stage, proposal, error, switchThread, setPage } = session
  const visible = useUIStore(s => s.isAgentOpen)
  const input = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const focusAfterBack = useRef(false)
  const [jump, setJump] = useState(false)
  const [dragging, setDragging] = useState(false)
  const hasMessages = active.messages.length > 0
  const back = () => {
    focusAfterBack.current = true
    session.clearError(); chat()
  }
  const end = () => {
    const el = scroll.current
    if (el) el.scrollTop = el.scrollHeight
    stick.current = true; setJump(false)
  }
  useDismissiblePanel(panel, page === 'settings' || typeof page === 'object', back)
  useLayoutEffect(() => {
    if (!visible || page !== 'chat') return
    if (focusAfterBack.current) {
      focusAfterBack.current = false
      input.current?.focus({ preventScroll: true })
    }
    const el = scroll.current
    if (!el) return
    if (!hasMessages) { el.scrollTop = 0; setJump(false); return }
    if (!stick.current && !busy) { setJump(true); return }
    const reply = el.querySelector<HTMLElement>('.agent-answer:last-of-type')
    const top = reply ? reply.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop : el.scrollHeight
    el.scrollTop = busy ? el.scrollHeight : Math.min(el.scrollHeight - el.clientHeight, Math.max(0, top - 16))
  }, [active.messages.length, active.id, busy, visible, page, proposal, hasMessages, error])
  useLayoutEffect(() => { stick.current = true; setJump(false) }, [active.id])
  useEffect(() => { if (!visible) setDragging(false) }, [visible])
  const insert = (text: string) => {
    const current = active.draft.trimEnd()
    const prefix = current && current !== text ? current + '\n' : ''
    session.setDraft(prefix + text)
    requestAnimationFrame(() => {
      const el = input.current
      el?.focus({ preventScroll: true })
      el?.setSelectionRange(prefix.length, prefix.length + text.length)
    })
  }
  const canChangeThread = !busy && page !== 'settings' && typeof page !== 'object'
  return <>
    {toolbar && createPortal(<>
      <button disabled={!canChangeThread || (!hasMessages && !active.draft.trim())} aria-label="新建对话"
        title={!hasMessages && !active.draft.trim() ? '当前已是空白对话' : '新建对话'} onClick={() => { focusAfterBack.current = true; switchThread() }}>
        <Plus size={18} />
      </button>
      <button disabled={!canChangeThread} aria-label="历史对话" title={page === 'history' ? '返回对话' : '历史对话'}
        aria-expanded={page === 'history'} onClick={() => page === 'history' ? back() : setPage('history')}><History size={17} /></button>
    </>, toolbar)}
    {(history.storageError || models.error) && <p role="alert" className="agent-error">{history.storageError || models.error}</p>}
    {page === 'history' && <AgentHistoryPanel threads={history.threads} activeId={active.id}
      onSelect={id => { stick.current = true; switchThread(id) }} onRename={history.renameThread} onDelete={session.deleteThread} onClose={back} />}
    {(page === 'settings' || typeof page === 'object') && <div ref={panel} className="agent-settings-view">
      <div className="agent-back-bar">
        <button type="button" className="agent-link" aria-label={page === 'settings' ? '关闭 API 配置，返回对话' : '返回对话'} onClick={back}>
          <ArrowLeft size={16} />返回对话
        </button>
      </div>
      {page === 'settings' ? <div className="agent-settings-scroll">
        <AISettings data={models.configs} storageError={models.error} save={models.save} onDone={back} />
      </div> : <>
        <Feedback session={session} />
        <AgentPlanner plan={page} busy={busy} onPreview={session.planSlots} />
      </>}
    </div>}
    <div className="agent-chat" hidden={page !== 'chat'}
      onDragOver={e => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.dataTransfer.dropEffect = busy ? 'none' : 'copy'
        if (!busy) setDragging(true)
      }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
      onDrop={e => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault(); setDragging(false)
        if (!busy) void session.upload(Array.from(e.dataTransfer.files))
      }}>
      {dragging && <div className="agent-drop"><Paperclip size={26} />松开以添加附件</div>}
      <div className="agent-log">
        <div ref={scroll} className="agent-scroll" aria-label="Agent 对话" role="log" aria-live="polite" aria-relevant="additions"
          onScroll={e => {
            const el = e.currentTarget
            const far = el.scrollHeight - el.scrollTop - el.clientHeight > 90
            stick.current = !far; setJump(far && hasMessages)
          }}>
          <div className="agent-flow">
            {!hasMessages ?
              visible && page === 'chat' && <AgentHome ask={text => void session.sendLocal(text)} plan={() => session.plan()}
                prepare={id => void session.eventAction(id, 'prepare')} insert={insert} local={models.local} /> :
              <AgentMessages key={active.id} session={session} insert={insert} />}
            {proposal && <AgentReview key={active.messages.length} proposal={proposal} busy={busy} onApply={session.apply} onDiscard={session.discard} />}
            {busy && <p role="status" className="agent-progress"><Loader2 size={15} className="animate-spin" />{stage}</p>}
          </div>
        </div>
        {jump && !proposal && <button className="agent-latest" aria-label="滚动到最新消息" onClick={end}><ArrowDown size={17} /></button>}
      </div>
      <Feedback session={session} />
      <AgentComposer session={session} input={input} />
    </div>
  </>
}
