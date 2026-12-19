import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CalendarClock, Check, CheckCircle2, ChevronDown, Copy, Download, FileText, HardDrive, MoreHorizontal, Pencil, Sparkles, Trash2, Undo2 } from 'lucide-react'
import type { AgentMessage } from '../../stores/agentHistoryStore'
import type { GeneratedFile } from '../../integrations/agentArtifacts'
import useEventStore from '../../stores/eventStore'
import { clock, dayLabel, intervalLabel, preparationTime, quickExample, skippedTasks } from '../../utils/agentLocal'
import { courseTaskCompleted, courseTaskKind } from '../../utils/courseTasks'
import useNow from '../../utils/useNow'
import AgentChoices from '../AgentChoices'
import type { AgentSession } from './useAgentSession'

function CopyButton({ text }: { text: string }) {
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (!status) return
    const id = setTimeout(() => setStatus(''), 2000)
    return () => clearTimeout(id)
  }, [status])
  return <button className="agent-copy" aria-label="复制回复" title="复制回复" onClick={async () => {
    try { await navigator.clipboard.writeText(text); setStatus('已复制') }
    catch { setStatus('请选中文字复制') }
  }}>
    {status ? <span role="status">{status}</span> : <Copy size={13} />}
  </button>
}

// Small text-only Markdown subset: untrusted replies cannot add HTML, images or links.
function ReplyText({ text }: { text: string }) {
  return <div className="agent-text">{text.split('\n').map((line, i) => {
    const heading = /^#{1,4}\s/.test(line)
    const content = line.replace(/^#{1,4}\s+/, '').replace(/^[-*]\s+/, '• ')
      .split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((piece, n) => {
        if (piece.startsWith('**') && piece.endsWith('**') && piece.length > 4) return <b key={n}>{piece.slice(2, -2)}</b>
        if (piece.startsWith('`') && piece.endsWith('`') && piece.length > 2) return <code key={n}>{piece.slice(1, -1)}</code>
        return piece
      })
    return <Fragment key={i}>{i > 0 && '\n'}{heading ? <strong>{content}</strong> : content}</Fragment>
  })}</div>
}

// One schedule and one clock per conversation, even with many result lists.
function useResultCalendar(needed: boolean) {
  const events = useEventStore(s => s.events)
  const chains = useEventStore(s => s.eventChains)
  const eventTypes = useEventStore(s => s.eventTypes)
  const types = useMemo(() => [...eventTypes.values()], [eventTypes])
  const skipped = useMemo(() => needed ? skippedTasks([...events.values()], types, [...chains.values()]) : new Set<string>(),
    [needed, events, types, chains])
  const now = useNow()
  return useMemo(() => ({ events, chains, types, skipped, now }), [events, chains, types, skipped, now])
}

function Results({ ids, disabled, onAction, locate, calendar }: {
  ids: string[]; disabled: boolean; onAction: AgentSession['eventAction']; locate: AgentSession['locate']
  calendar: ReturnType<typeof useResultCalendar>
}) {
  const { events, chains, types, skipped, now } = calendar
  const [menu, setMenu] = useState<string>()
  const [limit, setLimit] = useState(5)
  const items = [...new Set(ids)]
  return <div className="agent-results">
    {items.slice(0, limit).map(id => {
      const e = events.get(id)
      if (!e) return <p key={id} className="agent-muted">这项日程已删除</p>
      const kind = courseTaskKind(e, types)
      const deadline = kind === '作业' || kind === '实验报告' || kind === '实验验收'
      const done = kind && courseTaskCompleted(e, kind, now)
      const skip = skipped.has(id)
      const late = deadline && !done && !skip && e.endTime < now
      const prepare = !skip && preparationTime(e, kind, now)
      const context = [chains.get(e.chainId)?.name, e.properties.location || e.properties.地点].filter(v => v && v !== e.name).join(' · ')
      return <div key={id} className="agent-result" data-late={late}>
        <div>
          <button className="agent-result-link" onClick={() => locate(id)}>
            <strong><span className="sr-only">定位：</span>{e.name}</strong>
            <span>{deadline ? `${dayLabel(e.endTime)} ${clock(e.endTime)} 截止` : intervalLabel(e.startTime, e.endTime)}
              {skip ? ' · 已跳过' : late ? ' · 已逾期' : done ? ' · 已完成' : ''}</span>
            {context && <small>{context}</small>}
          </button>
          <button className="agent-icon-button" title="日程操作" aria-label={`日程操作：${e.name}`} aria-expanded={menu === id}
            disabled={disabled} onClick={() => setMenu(menu === id ? undefined : id)}><MoreHorizontal size={17} /></button>
        </div>
        {prepare && !disabled && <button className="agent-prepare" onClick={() => { setMenu(undefined); void onAction(id, 'prepare') }}>
          <CalendarClock size={15} />{kind === '考试' ? '安排考前复习' : '安排准备时间'}<span className="sr-only">：{e.name}</span>
        </button>}
        {menu === id && !disabled && <div className="agent-result-tools">
          <button onClick={() => { setMenu(undefined); void onAction(id, 'move') }}><CalendarClock size={14} />{deadline ? '改截止' : '改期'}</button>
          {deadline && !done && !skip && <button onClick={() => { setMenu(undefined); void onAction(id, 'done') }}><Check size={14} />标为完成</button>}
          <button className="agent-negative" onClick={() => { setMenu(undefined); void onAction(id, 'delete') }}><Trash2 size={14} />删除</button>
        </div>}
      </div>
    })}
    {items.length > limit && <button className="agent-more" onClick={() => setLimit(limit + 20)}>再看 {Math.min(20, items.length - limit)} 项<ChevronDown size={14} /></button>}
  </div>
}

function DownloadFile({ file }: { file: GeneratedFile }) {
  const [error, setError] = useState(false)
  return <>
    <button className="agent-file" aria-label={'下载 ' + file.name} onClick={async () => {
      try { setError(false); (await import('../../utils/agentDownloads')).downloadAgentFile(file) }
      catch { setError(true) }
    }}><FileText size={17} /><span>{file.name}</span><Download size={16} /></button>
    {error && <p className="agent-negative" role="alert">下载失败，请重试或重新生成文件。</p>}
  </>
}

interface Props {
  message: AgentMessage
  calendar?: ReturnType<typeof useResultCalendar>
  last: boolean
  busy: boolean
  hasPreview: boolean
  canUndo: boolean
  onUndo: () => void
  onAction: AgentSession['eventAction']
  locate: AgentSession['locate']
  onReply: (value: string) => void
  onInsert: (value: string) => void
  onLocal: (value: string) => void
}

function Message({ message: m, calendar, last, busy, hasPreview, canUndo, onUndo, onAction, locate, onReply, onInsert, onLocal }: Props) {
  if (m.role === 'user') return <div className="agent-user">
    <div className="agent-user-text">{m.text}
      {m.files?.map((name, i) => <span key={i}><FileText size={14} />{name}</span>)}
    </div>
    <div className="agent-user-meta">
      {m.status === 'failed' ? '未发送成功' : m.status === 'cancelled' ? '已停止' : ''}
      <button className="agent-icon-button" aria-label="再次编辑" title="填回输入框" disabled={busy} onClick={() => onInsert(m.text)}><Pencil size={13} /></button>
    </div>
  </div>
  const local = m.source === 'local'
  const applied = m.status === 'applied'
  const receipt = applied ? (canUndo ? '已应用到日程，可整体撤销。' : '已应用到日程。') : m.status === 'undone' ? '已撤销这批修改。' : ''
  return <article className="agent-answer" data-source={m.source}>
    <div className="agent-byline">
      {applied ? <CheckCircle2 className="agent-completed" size={16} /> : local ? <HardDrive size={16} /> : <Sparkles size={16} />}
      <strong>{local ? '本地助手' : '日程 Agent'}</strong>
      {m.source === 'chat' && <span>仅对话</span>}
      {m.at && <time title={new Date(m.at).toLocaleString('zh-CN')} dateTime={m.at}>{clock(new Date(m.at))}</time>}
      <CopyButton text={receipt ? [receipt, m.receipt].filter(Boolean).join('\n') : m.text} />
    </div>
    {receipt ? <>
      <p>{receipt}</p>
      <p className="agent-muted">{m.receipt}</p>
      {!local && <details className="agent-original"><summary>查看原建议<ChevronDown size={13} /></summary><ReplyText text={m.text} /></details>}
    </> : <ReplyText text={m.text} />}
    {m.status === 'discarded' && <p className="agent-muted">预览已取消</p>}
    {m.status === 'preview' && (!last || !hasPreview) && <p className="agent-muted">这份预览未应用。请重新发送以更新预览。</p>}
    {last && m.help && <div className="agent-samples">
      {[quickExample, '明天下午有什么课？', '找 90 分钟空档'].map(text => <button key={text} onClick={() => onInsert(text)}>{text}</button>)}
    </div>}
    {last && local && !m.status && m.ids?.length === 0 && <div className="agent-samples">
      <button onClick={() => onLocal('找 60 分钟空档')}>找空档安排自习</button>
      <button onClick={() => onInsert(quickExample)}>试着添加一项日程</button>
    </div>}
    {last && !receipt && !!m.choices?.length && <AgentChoices choices={m.choices} disabled={busy} onReply={onReply} />}
    {m.generatedFiles?.map((file, i) => <DownloadFile key={i} file={file} />)}
    {calendar && !!m.ids?.length && <Results calendar={calendar} ids={m.ids} disabled={busy || hasPreview} onAction={onAction} locate={locate} />}
    {applied && canUndo && <button className="agent-link" disabled={busy || hasPreview} onClick={onUndo}><Undo2 size={14} />撤销这批修改</button>}
  </article>
}

const Item = memo(Message)

export default function AgentMessages({ session, insert }: { session: AgentSession; insert: (text: string) => void }) {
  const { active, locate, busy, undoIndex, proposal } = session
  // Keep row callbacks stable while typing, but route clicks to the latest
  // draft, model, preview and history. Only changed rows need to re-render.
  const current = useRef({ session, insert })
  useLayoutEffect(() => { current.current = { session, insert } })
  const handlers = useMemo(() => ({
    onUndo: () => current.current.session.undoLast(),
    onAction: (...args: Parameters<AgentSession['eventAction']>) => current.current.session.eventAction(...args),
    onReply: (text: string) => current.current.session.send(text),
    onInsert: (text: string) => current.current.insert(text),
    onLocal: (text: string) => current.current.session.sendLocal(text),
  }), [])
  const [limit, setLimit] = useState(30)
  const start = Math.max(0, active.messages.length - limit)
  const messages = active.messages.slice(start)
  const calendar = useResultCalendar(messages.some(m => !!m.ids?.length))
  return <>
    {start > 0 && <button className="agent-more" onClick={() => setLimit(limit + 30)}>查看更早的消息</button>}
    {messages.map((message, i) => <Item key={start + i} calendar={message.ids?.length ? calendar : undefined}
      message={message} last={start + i === active.messages.length - 1} busy={busy}
      hasPreview={!!proposal} canUndo={start + i === undoIndex} locate={locate} {...handlers} />)}
  </>
}
