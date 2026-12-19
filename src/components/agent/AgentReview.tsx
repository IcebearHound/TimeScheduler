import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, ChevronDown, Pencil, RotateCcw } from 'lucide-react'
import type { Action, Snapshot } from '../../integrations/contracts'
import { canSelectActions, reviewActions, type Proposal, type ReviewRow } from '../../utils/agentReview'
import { formatDate } from '../../utils/dateUtils'
import { nextAvailable } from '../../utils/availability'
import { preparationLabel, type Preparation } from '../../utils/agentLocal'

type Entry = Snapshot['events'][number]
type Edit = Pick<Entry, 'name' | 'startTime' | 'endTime' | 'properties'>
const localDate = (value: string | number) => formatDate(new Date(value), 'YYYY-MM-DDTHH:mm')

function Adjust({ entry, preparation, onDone }: { entry: Entry; preparation?: Preparation; onDone: (changes?: Edit) => void }) {
  const form = useRef<HTMLFormElement>(null)
  useLayoutEffect(() => { form.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const [name, setName] = useState(entry.name)
  const original = entry.properties.location ?? entry.properties.地点 ?? ''
  const [place, setPlace] = useState(original)
  const [start, setStart] = useState(localDate(entry.startTime))
  const [end, setEnd] = useState(localDate(entry.endTime))
  const invalid = !(new Date(end) > new Date(start)) ? '结束时间应晚于开始时间。'
    : preparation && new Date(end) > preparation.until ? `准备时间不能超过原日程：${preparationLabel(preparation)}。`
    : preparation && +new Date(start) < Date.now() ? '请选择尚未开始的时间。' : ''
  const iso = (date: string, initial: string) => date === localDate(initial) ? initial : new Date(date).toISOString()
  return <form ref={form} className="agent-adjust" onSubmit={e => {
    e.preventDefault()
    if (invalid || !name.trim()) return
    const properties = { ...entry.properties }
    if (place.trim() !== original) {
      const key = properties.location == null && properties.地点 != null ? '地点' : 'location'
      properties[key] = place.trim()
    }
    onDone({ name: name.trim(), startTime: iso(start, entry.startTime), endTime: iso(end, entry.endTime), properties })
  }}>
    <label>名称<input className="workspace-input" value={name} onChange={e => setName(e.target.value)} maxLength={500} /></label>
    <label>开始<input className="workspace-input" type="datetime-local" value={start} onChange={e => {
      const next = e.target.value
      const duration = +new Date(end) - +new Date(start)
      if (next && duration > 0) setEnd(localDate(+new Date(next) + duration))
      setStart(next)
    }} /></label>
    <label>结束<input className="workspace-input" type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} /></label>
    <label>地点<input className="workspace-input" value={place} onChange={e => setPlace(e.target.value)} maxLength={20000} placeholder="选填" /></label>
    {invalid && <p className="agent-negative" role="alert">{invalid}</p>}
    <div className="agent-actions">
      <button type="submit" className="agent-primary" disabled={!!invalid || !name.trim()}>更新预览</button>
      <button type="button" className="agent-secondary" onClick={() => onDone()}>放弃调整</button>
    </div>
  </form>
}

function Fields({ row }: { row: ReviewRow }) {
  const show = row.title === '修改' || row.title === '修改规则' ? Math.min(3, row.fields.length) : 0
  const changes = row.fields.map(({ label, before, value }, i) => <div key={i} className="agent-diff" data-time={label === '时间'}>
    <dt>{label}</dt>
    <dd>{before != null && <del>{before}</del>}<span>{before != null && <span className="agent-diff-arrow"> → </span>}{value}</span></dd>
  </div>)
  const place = row.entry?.properties.location ?? row.entry?.properties.地点
  return <>
    {row.detail && <p className="agent-review-time">{row.detail}</p>}
    {place && !show && <p className="agent-muted">{place}</p>}
    {show > 0 && <dl>{changes.slice(0, show)}</dl>}
    {changes.length > show && <details>
      <summary>{show ? `其余 ${changes.length - show} 处变更` : '查看详情'}<ChevronDown size={13} /></summary>
      <dl>{changes.slice(show)}</dl>
    </details>}
  </>
}

export default function AgentReview({ proposal, busy, onApply, onDiscard }: {
  proposal: Proposal; busy: boolean; onApply: (actions: Action[]) => void; onDiscard: () => void
}) {
  const [actions, setActions] = useState(proposal.actions)
  const [omitted, setOmitted] = useState(new Set<number>())
  const [editing, setEditing] = useState<number>()
  const [expanded, setExpanded] = useState(false)
  const [unavailable, setUnavailable] = useState<number>()
  const selectable = useMemo(() => canSelectActions(proposal), [proposal])
  const rows = useMemo(() => reviewActions(proposal.snapshot, actions, omitted), [proposal, actions, omitted])
  const selected = actions.filter((_, i) => !omitted.has(i))
  const adding = selected.some(a => a.op === 'create_chain' || a.op === 'create_event')
  const destination = proposal.snapshot.groups.find(g => g.id === proposal.snapshot.activeGroupId)?.name || '默认事件组'
  const deleting = selected.filter(a => a.op === 'delete_event').length
  const hiddenDeletion = !expanded && actions.some((a, i) => i >= 6 && !omitted.has(i) && a.op === 'delete_event')
  const overlaps = rows.filter(r => r.conflict).length
  const change = (index: number, values?: Partial<Edit>) => {
    setEditing(undefined)
    if (!values) return
    setUnavailable(undefined)
    setActions(actions.map((a, i) => {
      if (i !== index) return a
      if (a.op === 'create_event') return { ...a, event: { ...a.event, ...values } }
      if (a.op === 'update_event') return { ...a, changes: { ...a.changes, ...values } }
      return a
    }))
  }
  const shift = (entry: Entry, index: number) => {
    const events = new Map(proposal.snapshot.events.map(e => [e.id, e]))
    rows.forEach((row, i) => {
      if (omitted.has(i) || !row.entry) return
      if (actions[i].op === 'delete_event') events.delete(row.entry.id)
      else events.set(row.entry.id, row.entry)
    })
    const start = new Date(entry.startTime)
    const others = [...events.values()].map(e => ({ id: e.id, startTime: new Date(e.startTime), endTime: new Date(e.endTime) }))
    const slot = nextAvailable(others, start, (Date.parse(entry.endTime) - +start) / 60000, new Date(), entry.id)
    if (!slot || (proposal.preparation && slot.end > proposal.preparation.until)) { setUnavailable(index); return }
    change(index, { startTime: slot.start.toISOString(), endTime: slot.end.toISOString() })
  }

  return <fieldset disabled={busy} className="agent-review" aria-label="日程变更预览">
    <div className="agent-review-heading">
      <h4>即将应用 {selected.length} 项操作</h4>
      {selectable && <button className="agent-link" disabled={editing != null} onClick={() => {
        setOmitted(omitted.size ? new Set() : new Set(actions.map((_, i) => i)))
        setUnavailable(undefined)
      }}>{omitted.size ? '全选' : '全不选'}</button>}
    </div>
    {adding && <p className="agent-muted">新增到「{destination}」</p>}
    {actions.length > 1 && !selectable && <p className="agent-muted">含关联操作，需要一起应用。</p>}
    {!!deleting && <p className="agent-negative">包含 {deleting} 项删除</p>}
    {!!overlaps && <p className="agent-warning">{overlaps} 项安排与其他日程重叠</p>}
    {rows.slice(0, expanded ? rows.length : 6).map((row, i) => {
      const included = !omitted.has(i)
      const canAdjust = included && row.entry && actions[i].op !== 'delete_event' && (actions.length === 1 || selectable)
      return <div key={i} data-omitted={!included} className="agent-review-row">
        <div className="agent-review-name">
          {selectable && <input type="checkbox" disabled={editing != null} checked={included} aria-label={`应用第 ${i + 1} 项：${row.name}`} onChange={() => {
            const result = new Set(omitted)
            if (included) result.add(i); else result.delete(i)
            setOmitted(result); setUnavailable(undefined)
          }} />}
          <span data-operation={actions[i].op}>{row.title}</span>
          <strong>{row.name}</strong>
          {canAdjust && editing == null && <button className="agent-icon-button" title="调整安排" aria-label={`调整：${row.name}`} onClick={() => setEditing(i)}><Pencil size={14} /></button>}
        </div>
        {editing === i && row.entry ? <Adjust entry={row.entry} preparation={proposal.preparation} onDone={values => change(i, values)} /> :
          <>
            <Fields row={row} />
            {row.conflict && <div className="agent-conflict"><p><AlertTriangle size={15} />{row.conflict}</p>
              {unavailable === i ? <span>{proposal.preparation ? '截止范围内未找到等长空档。' : '接下来 7 天没有等长空档。'}</span> : canAdjust && <button disabled={editing != null} onClick={() => shift(row.entry!, i)}>顺延到下个空档</button>}
            </div>}
            {actions[i] !== proposal.actions[i] && editing == null && <button className="agent-link" onClick={() => {
              setActions(actions.map((a, j) => i === j ? proposal.actions[i] : a)); setUnavailable(undefined)
            }}><RotateCcw size={13} />还原此项</button>}
          </>}
      </div>
    })}
    {!expanded && rows.length > 6 && <button className="agent-more" onClick={() => setExpanded(true)}>展开其余 {rows.length - 6} 项<ChevronDown size={14} /></button>}
    {editing == null && <div className="agent-actions">
      {hiddenDeletion && <p className="agent-negative">请先展开其余操作并核对要删除的日程。</p>}
      <button className={deleting ? 'agent-danger' : 'agent-primary'} disabled={!selected.length || hiddenDeletion} onClick={() => onApply(selected)}>
        <Check size={15} />{deleting ? (deleting === selected.length ? `确认删除 ${deleting} 项` : `应用并删除 ${deleting} 项`) : '确认应用到存档'}
      </button>
      <button className="agent-secondary" onClick={onDiscard}>取消预览</button>
    </div>}
  </fieldset>
}
