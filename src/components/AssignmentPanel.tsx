import useUIStore from '../stores/uiStore'
import useLayoutStore from '../stores/layoutStore'
import AppPanel from './AppPanel'
import { useMemo, useRef, useState } from 'react'
import AssignmentTimeline from './AssignmentTimeline'
import useEventStore from '../stores/eventStore'
import { Event } from '../types/event'
import { applyActions, captureArchive } from '../integrations/archive'
import { Action, Snapshot, projectActions, snapshotRevision } from '../integrations/contracts'
import { AssignmentRow, assignmentActions, localDateTime, safeSubmissionLink } from '../utils/assignmentTable'
import { CourseTaskKind, CourseTaskNumberCategory, courseTaskNumberCategory, courseTaskCategory, courseTaskCompleted, courseTaskKind, courseTaskKinds, courseTaskStatus, courseTaskTime, nextLabClass, sortedCourseTasks } from '../utils/courseTasks'
import { CourseTaskInput, configureCourseTaskRulesActions, createCourseTaskActions, setCourseTaskRowTypeActions, setCourseTaskStatusActions, setCourseTaskNumberActions, setCourseTaskKindActions, setCourseTaskSkipActions, updateCourseTaskActions } from '../integrations/courseTasks'
import type { TaskQuickChange } from './CourseTaskQuickMenu'
import CourseTaskIcon from './CourseTaskIcon'
import CourseTaskRulesPanel from './CourseTaskRulesPanel'
import { buildCourseTaskSchedule } from '../utils/courseTaskSchedule'
import { createWeeklyLabActions, createWeeklyTaskActions } from '../utils/weeklyTasks'
import { detectTaskNumbers, TaskNumberSuggestion } from '../utils/taskNumberDetection'
import TaskNumberImportPanel from './TaskNumberImportPanel'
import { calculateReportDeadline, ReportDeadlineRule } from '../utils/reportDeadline'

const empty: AssignmentRow = { course: '', name: '', deadline: '', kind: '作业', link: '', submission: '', content: '', notes: '' }
export default function AssignmentPanel() {
  const mobile = useLayoutStore(s => s.isMobile)
  const events = useEventStore(s => s.events), chains = useEventStore(s => s.eventChains), types = useEventStore(s => s.eventTypes)
  const [form, setForm] = useState<AssignmentRow>(empty), [editing, setEditing] = useState<string | null>(null)
  const [creatingCourse, setCreatingCourse] = useState(false)
  const [initialNumber, setInitialNumber] = useState('')
  const [numberReview, setNumberReview] = useState<{ rows: AssignmentRow[]; suggestions: TaskNumberSuggestion[]; snapshot: Snapshot; revision: string } | null>(null)
  const [message, setMessage] = useState(''), [paste, setPaste] = useState(''), [preview, setPreview] = useState<{ rows: AssignmentRow[]; actions: Action[]; revision: string } | null>(null)
  const [menu, setMenu] = useState(false), [mode, setMode] = useState<'quick' | 'table' | null>(null)
  const [busy, setBusy] = useState(false)
  const [showAllCourses, setShowAllCourses] = useState(false)
  const [acceptance, setAcceptance] = useState(''), [report, setReport] = useState('')
  const [reportNumber, setReportNumber] = useState('')
  const [addReport, setAddReport] = useState(false)
  const [reportMode, setReportMode] = useState<'manual' | 'after_days' | 'weekday'>('after_days')
  const [reportDays, setReportDays] = useState(7), [reportWeekday, setReportWeekday] = useState(0), [reportTime, setReportTime] = useState('23:59')
  const [rulesCategory, setRulesCategory] = useState<CourseTaskNumberCategory>()
  const [rulesCourseId, setRulesCourseId] = useState<string | null>(null)
  const [weekly, setWeekly] = useState(false), [repeatCount, setRepeatCount] = useState(16), [intervalWeeks, setIntervalWeeks] = useState(1)
  const [skipHoliday, setSkipHoliday] = useState(false)
  const transaction = useRef(Promise.resolve())
  const enqueue = (job: () => Promise<void>) => { transaction.current = transaction.current.then(() => run(job)) }
  const quickChange = (id: string, change: TaskQuickChange) => {
    const result = transaction.current.then(async () => {
      if ('completed' in change) { useEventStore.getState().setCourseTaskCompleted(id, change.completed); setMessage('快捷调整已保存，可撤销'); return }
      const current = captureArchive()
      const actions = 'number' in change ? setCourseTaskNumberActions(current, id, change.number) : 'kind' in change ? setCourseTaskKindActions(current, id, change.kind) : setCourseTaskSkipActions(current, id, change.skipped)
      if (actions.length) await applyActions(actions, await snapshotRevision(current))
      setMessage('快捷调整已保存，可撤销')
    })
    transaction.current = result.catch(() => {})
    return result
  }
  const scheduled = ['实验课', '考试'].includes(form.kind)
  const editor = useRef<HTMLFormElement>(null)
  const taskTypes = useMemo(() => [...types.values()], [types])
  const tasks = useMemo(() => sortedCourseTasks([...events.values()], taskTypes), [events, taskTypes])
  const schedule = useMemo(() => buildCourseTaskSchedule(tasks, taskTypes, [...chains.values()]), [tasks, taskTypes, chains])
  const revealEditor = () => { setMode('quick'); setMenu(false); setMessage('') }
  const courses = useMemo(() => { const ids = new Set(tasks.map(e => e.chainId)); return [...chains.values()].filter(c => ids.has(c.id)) }, [chains, tasks])
  const courseOptions = [...chains.values()].map(chain => {
    const sameName = [...chains.values()].filter(c => c.name.trim() === chain.name.trim())
    return { id: chain.id, label: sameName.length > 1 ? `${chain.name} · ${types.get(chain.typeId)?.name || '课程'}（同名 ${sameName.findIndex(c => c.id === chain.id) + 1}）` : chain.name }
  })
  const edit = (e: Event) => { setEditing(e.id); setAcceptance(''); setReport(''); setAddReport(false); setReportNumber(''); setForm({ course: e.chainId, name: e.name, startTime: localDateTime(new Date(e.startTime)), deadline: localDateTime(new Date(e.endTime)), kind: courseTaskKind(e, taskTypes)!, labGroupId: e.properties.labGroupId, link: e.properties.submissionUrl || '', submission: e.properties.submissionMethod || '', content: e.properties.taskContent || '', notes: e.properties.notes || '' }); revealEditor() }
  const startNew = (course = '') => { const row = tasks.filter(e => e.chainId === course); const category = row.length ? courseTaskCategory(courseTaskKind(row[0], taskTypes)!) : '作业'; setEditing(null); setCreatingCourse(false); setInitialNumber(''); setForm({ ...empty, course, kind: category === '实验' ? '实验课' : category }); setAcceptance(''); setReport(''); setAddReport(false); setReportNumber(''); setWeekly(false); setSkipHoliday(false); revealEditor() }
  const related = form.labGroupId ? tasks.filter(e => e.properties.labGroupId === form.labGroupId && e.id !== editing && e.chainId === events.get(editing || '')?.chainId) : []
  const hasAcceptance = related.some(e => courseTaskKind(e, taskTypes) === '实验验收')
  const hasReport = related.some(e => courseTaskKind(e, taskTypes) === '实验报告')
  const reportRule: ReportDeadlineRule | undefined = reportMode === 'manual' ? undefined : reportMode === 'after_days' ? { mode: 'after_days', days: reportDays, time: reportTime } : { mode: 'weekday', weekday: reportWeekday, time: reportTime }
  let reportPreview = '', reportError = ''
  if (form.kind === '实验课' && addReport && !hasReport) {
    try {
      reportPreview = reportRule ? calculateReportDeadline(new Date(form.deadline), reportRule) : new Date(report).toISOString()
      if (+new Date(reportPreview) <= +new Date(form.deadline)) throw new Error('报告截止时间必须晚于实验结束时间')
    } catch (error) { reportError = reportMode === 'manual' && !report ? '请选择报告截止时间' : error instanceof Error ? error.message : '请检查截止规则' }
  }
  const run = async (job: () => Promise<void>) => { setBusy(true); setMessage(''); try { await job() } catch (e) { setMessage(e instanceof Error ? e.message : '操作失败') } finally { setBusy(false) } }
  const prepare = async (source: ArrayBuffer | string) => {
    const { parseAssignmentWorkbook } = await import('../utils/assignmentWorkbook')
    const rows = parseAssignmentWorkbook(source), snapshot = captureArchive()
    const actions = assignmentActions(snapshot, rows), revision = await snapshotRevision(snapshot), suggestions = detectTaskNumbers(rows)
    setPreview(null)
    if (suggestions.length) setNumberReview({ rows, suggestions, snapshot, revision })
    else setPreview({ rows, actions, revision })
  }
  const addMenu = <div className="relative">
    <button type="button" aria-label="＋ 添加作业 / 实验" aria-expanded={menu} className={mobile ? 'workspace-button primary' : 'workspace-button'} onClick={() => setMenu(!menu)}>{mobile ? '＋ 添加' : '＋ 添加作业 / 实验'}</button>
    {menu && <>
      <button aria-label="关闭添加任务菜单" data-dismiss-layer className="fixed inset-0 z-40" onClick={() => setMenu(false)} />
      <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-36 rounded-xl border bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-800">
        <button role="menuitem" className="workspace-button block w-full" onClick={() => startNew()}>快捷添加</button>
        <button role="menuitem" className="workspace-button mt-1 block w-full" onClick={() => { setMode('table'); setMenu(false) }}>从表格获取</button>
      </div>
    </>}
  </div>
  return <div className="assignment-panel space-y-5">
    {!mobile && <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">作业 / 实验</h3>{addMenu}</div>}
    <div onDoubleClick={e => { if (!(e.target as HTMLElement).closest('button, input, select, textarea, summary, a')) { window.getSelection()?.removeAllRanges(); useUIStore.getState().setRightPanelExpanded(!useUIStore.getState().rightPanelExpanded) } }}>
    {!mobile && <p className="hidden text-[10px] text-slate-400 md:block">双击面板空白处可全屏放大；也可使用右上角放大按钮。</p>}
    <AssignmentTimeline mobileAddMenu={mobile ? addMenu : undefined} courses={courses} tasks={tasks} types={taskTypes} onEdit={edit} onRules={(courseId, typeId) => { const task = tasks.find(e => e.chainId === courseId && e.typeId === typeId); setRulesCategory(task ? courseTaskNumberCategory(courseTaskKind(task, taskTypes)!) : undefined); setRulesCourseId(courseId) }} onQuickChange={quickChange} onToggle={(event, completed) => {
      const result = transaction.current.then(() => { useEventStore.getState().setCourseTaskCompleted(event.id, completed); setMessage('已更新完成状态，可撤销') })
      transaction.current = result.catch(e => { setMessage(e instanceof Error ? e.message : '保存失败') })
      return result
    }} onTypeChange={(courseId, sourceTypeId, targetTypeId) => enqueue(async () => { const current = captureArchive(), actions = setCourseTaskRowTypeActions(current, courseId, sourceTypeId, targetTypeId); if (actions.length) await applyActions(actions, await snapshotRevision(current)); setMessage('该行事件类型已更新，可撤销') })} /></div>
    {rulesCourseId && chains.get(rulesCourseId) && <CourseTaskRulesPanel key={rulesCourseId} course={chains.get(rulesCourseId)!} initialCategory={rulesCategory} tasks={tasks.filter(e => e.chainId === rulesCourseId)} types={taskTypes} onClose={() => setRulesCourseId(null)} onSave={async rules => { const current = captureArchive(); await applyActions(configureCourseTaskRulesActions(current, rulesCourseId, rules), await snapshotRevision(current)); setMessage('编号与跳过规则已保存，可撤销') }} />}
    <details className="space-y-3" onToggle={e => setShowAllCourses(e.currentTarget.open)}><summary className="cursor-pointer text-sm font-medium">全部课程任务 · {tasks.length} 项（含历史与远期）</summary>
    {showAllCourses && <div className="space-y-3" aria-label="课程任务线路">
      {!courses.length && <p className="p-6 text-center text-slate-500">暂无课程任务，添加实验课、验收、报告或作业后显示。</p>}
      {courses.map(c => {
        const courseTasks = tasks.filter(e => e.chainId === c.id)
        return <div key={c.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <div className="flex items-center justify-between"><strong style={{ color: c.color }}>{c.name}</strong><button className="workspace-button" onClick={() => startNew(c.id)}>＋ 添加任务</button></div>
          <p className="mt-1 text-xs text-slate-500">{courseTaskKinds.slice(1).map(kind => `${kind === '实验验收' ? '待验收' : kind === '实验报告' ? '待交报告' : kind === '考试' ? '待考试' : '待交作业'} ${courseTasks.filter(e => courseTaskKind(e, taskTypes) === kind && !schedule.entries.get(e.id)?.skipped && !courseTaskCompleted(e, kind, new Date())).length}`).join(' · ')}</p>
          <div className="flex gap-6 overflow-x-auto py-3">
            {courseTasks.map(e => <button key={e.id} onClick={() => edit(e)} className="relative min-w-32 text-left text-xs" title="修改任务详情">
              <span className="absolute left-2 right-[-24px] top-2 h-0.5" style={{ background: c.color }} />
              <span className="relative mb-2 block w-fit bg-white dark:bg-slate-900"><CourseTaskIcon kind={courseTaskKind(e, taskTypes)!} /></span>
              <span className="block font-medium">{e.name}</span><span className="block text-slate-500">{courseTaskTime(e, courseTaskKind(e, taskTypes)!).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
              <span>{courseTaskKind(e, taskTypes)} · {courseTaskStatus(e, courseTaskKind(e, taskTypes)!, new Date())}</span>
            </button>)}
          </div>
        </div>
      })}
    </div>}
    </details>
    {mode === 'quick' && <AppPanel title={editing ? '修改任务详情' : '快捷添加作业 / 实验'} onClose={() => setMode(null)}><form ref={editor} className="assignment-form" onSubmit={event => { event.preventDefault(); void run(async () => {
      const snapshot = captureArchive(), revision = await snapshotRevision(snapshot)
      const group = form.labGroupId || (form.kind === '实验课' ? crypto.randomUUID() : undefined)
      if (reportError) throw new Error(reportError)
      const extraRows: AssignmentRow[] = form.kind === '实验课' ? [
        ...(!hasAcceptance && acceptance ? [{ ...form, kind: '实验验收', deadline: acceptance, startTime: '', labGroupId: group }] : []),
        ...(!hasReport && addReport && reportPreview ? [{ ...form, kind: '实验报告', deadline: reportPreview, startTime: '', labGroupId: group }] : []),
      ] : []
      if (editing) {
        const e = events.get(editing); if (!e) throw new Error('该任务已删除')
        const actions = updateCourseTaskActions(snapshot, editing, { name: form.name, endTime: new Date(form.deadline).toISOString(), ...(scheduled ? { startTime: new Date(form.startTime!).toISOString() } : {}), submissionUrl: safeSubmissionLink(form.link), submissionMethod: form.submission, taskContent: form.content, notes: form.notes })
        const target = snapshot.eventChains.find(c => c.id === form.course)
        if (!target) throw new Error('请选择所属事件链')
        if (actions[0].op === 'update_event') actions[0].changes.chainId = target.id
        if (group && actions[0].op === 'update_event') actions[0].changes.properties = { ...actions[0].changes.properties, labGroupId: group }
        for (const row of extraRows) actions.push(...createCourseTaskActions(snapshot, { courseId: target.id, name: form.name, kind: row.kind as '实验验收' | '实验报告', endTime: new Date(row.deadline).toISOString(), labGroupId: group, ...(row.kind === '实验报告' && reportNumber !== '' ? { number: Number(reportNumber) } : {}) }))
        await applyActions(actions, revision)
      } else {
        let chain = creatingCourse ? undefined : snapshot.eventChains.find(c => c.id === form.course)
        const actions: Action[] = []
        if (creatingCourse) {
          if (!form.course.trim()) throw new Error('请输入新课程名称')
          if (snapshot.eventChains.some(c => c.name.trim() === form.course.trim())) throw new Error('已有同名课程，请在课程下拉框中选择已有课程')
          const typeId = snapshot.eventTypes.find(t => t.category === 'course')?.id
          if (!typeId) throw new Error('请先创建课程事件类型')
          const stamp = new Date().toISOString()
          chain = { id: crypto.randomUUID(), name: form.course.trim(), typeId, color: '#6366f1', defaultReminders: [], createdAt: stamp, updatedAt: stamp }
          actions.push({ op: 'create_chain', id: chain.id, chain: { name: chain.name, typeId, color: chain.color, defaultReminders: [] } })
        }
        if (!chain) throw new Error('所选课程不存在或已删除，请重新选择课程')
        const context = { ...snapshot, eventChains: creatingCourse ? [...snapshot.eventChains, chain] : snapshot.eventChains }
        const inputs: CourseTaskInput[] = [{ ...form, labGroupId: group }, ...extraRows].map((row, index) => ({ courseId: chain.id, name: row.name, kind: row.kind as CourseTaskKind, ...(index === 0 && initialNumber !== '' ? { number: Number(initialNumber) } : {}), endTime: new Date(row.deadline).toISOString(), ...(['实验课', '考试'].includes(row.kind) ? { startTime: new Date(row.startTime!).toISOString() } : {}), ...(row.labGroupId ? { labGroupId: row.labGroupId } : {}), submissionUrl: row.link, submissionMethod: row.submission, taskContent: row.content, notes: row.notes }))
        const rule = { count: weekly ? repeatCount : 1, intervalWeeks }
        if (form.kind === '实验课') {
          actions.push(...createWeeklyLabActions(context, { courseId: chain.id, name: form.name, startTime: new Date(form.startTime!).toISOString(), endTime: new Date(form.deadline).toISOString(), ...(initialNumber !== '' ? { number: Number(initialNumber) } : {}), ...(acceptance ? { acceptanceDeadline: new Date(acceptance).toISOString() } : {}), ...(addReport ? { ...(reportRule ? { reportDeadlineRule: reportRule } : { reportDeadline: reportPreview }), ...(reportNumber !== '' ? { reportNumber: Number(reportNumber) } : {}) } : {}), submissionUrl: form.link, submissionMethod: form.submission, taskContent: form.content, notes: form.notes }, rule))
        } else actions.push(...createWeeklyTaskActions(context, inputs, rule))
        if (skipHoliday) { const planned = projectActions(snapshot, actions, () => crypto.randomUUID()); actions.push({ op: 'set_course_task_rules', id: chain.id, rules: { ...planned.eventChains.find(c => c.id === chain.id)?.taskRules, skipHolidays: true } }) }
        await applyActions(actions, revision)
      }
      setEditing(null); setForm({ ...empty, course: form.course }); setMessage('已保存到事件链，可撤销'); setMode(null)
    }) }}>
      <h3 className="font-semibold assignment-form-wide flex items-center gap-2"><CourseTaskIcon kind={form.kind as CourseTaskKind} />{editing ? '修改任务详情' : '快捷添加课程任务'}</h3>
      {editing && events.get(editing) && <div className="assignment-form-wide rounded-xl border border-indigo-200 bg-indigo-50 p-3 dark:border-indigo-800 dark:bg-indigo-950"><p className="mb-2 text-sm font-semibold">{courseTaskStatus(events.get(editing)!, form.kind as CourseTaskKind, new Date())}</p><button type="button" disabled={busy} className="workspace-button primary w-full" onClick={() => void run(async () => { const current = captureArchive(), e = current.events.find(e => e.id === editing)!; await applyActions(setCourseTaskStatusActions(current, editing, !courseTaskCompleted(e, courseTaskKind(e, current.eventTypes)!, new Date())), await snapshotRevision(current)); setMessage('已更新完成状态') })}>{courseTaskCompleted(events.get(editing)!, form.kind as CourseTaskKind, new Date()) ? '标记为未完成' : form.kind === '实验验收' ? '标记为已验收' : scheduled ? '标记为已完成' : '标记为已提交'}</button></div>}
      {editing ? <label>所属事件链<select aria-label="所属事件链" className="workspace-input" value={form.course} onChange={e => setForm({ ...form, course: e.target.value })}>{courseOptions.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label> : <>
        <label>课程<select required aria-label="课程" className="workspace-input" value={creatingCourse ? '__new_course__' : form.course} onChange={e => { const isNew = e.target.value === '__new_course__'; setCreatingCourse(isNew); setForm({ ...form, course: isNew ? '' : e.target.value }); setMessage('') }}><option value="" disabled>选择已有课程</option>{courseOptions.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}<option value="__new_course__">＋ 新建课程</option></select></label>
        {creatingCourse && <label>新课程名称<input required className="workspace-input" value={form.course} onChange={e => setForm({ ...form, course: e.target.value })} /></label>}
      </>}
      <label>名称<input required className="workspace-input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
      {!editing && <label>本次编号（可选）<input aria-label="本次编号" type="number" min={0} max={100000} step={1} className="workspace-input" placeholder="留空沿用已有规则" value={initialNumber} onChange={e => setInitialNumber(e.target.value)} /><span className="mt-1 block text-xs text-slate-500">可从 0 开始；以本次为基准前后递推，每周重复自动续号；实验课与验收共用编号，实验报告独立编号。</span></label>}
      <label>类别<select aria-label="类别" disabled={!!editing} className="workspace-input" value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value })}>{courseTaskKinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
      {scheduled && <label>{form.kind === '考试' ? '考试开始时间' : '上课开始时间'}<input required type="datetime-local" className="workspace-input" value={form.startTime || ''} onChange={e => setForm({ ...form, startTime: e.target.value })} /></label>}
      <label>{form.kind === '考试' ? '考试结束时间' : form.kind === '实验课' ? '上课结束时间' : form.kind === '实验验收' ? '验收截止时间' : form.kind === '实验报告' ? '报告截止时间' : '作业截止时间'}<input required type="datetime-local" className="workspace-input" value={form.deadline} onChange={e => setForm({ ...form, deadline: e.target.value })} /></label>
      {!editing && <div className="assignment-form-wide space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 dark:border-indigo-800 dark:bg-indigo-950/30"><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={weekly} onChange={e => setWeekly(e.target.checked)} />每周重复</label>{weekly && <div className="grid grid-cols-2 gap-2"><label>间隔周数<input aria-label="间隔周数" className="workspace-input" type="number" min={1} max={12} value={intervalWeeks} onChange={e => setIntervalWeeks(Number(e.target.value))} /></label><label>重复次数（含本次）<input aria-label="重复次数" className="workspace-input" type="number" min={1} max={52} value={repeatCount} onChange={e => setRepeatCount(Number(e.target.value))} /></label></div>}<label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={skipHoliday} onChange={e => setSkipHoliday(e.target.checked)} />该课程遇法定节假日自动跳过作业／实验</label><p className="text-xs text-slate-500">生成固定次数的每周安排，可整体撤销。验收、报告随实验课按相同周数重复。跳过日和编号可在行首调整。</p></div>}
      {form.kind === '实验课' && <div className="assignment-form-wide space-y-2 rounded-lg border p-3 dark:border-slate-700">
        <p className="text-xs text-slate-500">可同时添加验收和报告，分别记录完成状态；未填写的事项不会创建。</p>
        {!hasAcceptance && <><label>新增验收截止时间<input type="datetime-local" className="workspace-input" value={acceptance} onChange={e => setAcceptance(e.target.value)} /></label><button type="button" className="workspace-button" onClick={() => {
          const target = editing || !creatingCourse ? chains.get(form.course) : undefined
          const next = target && form.startTime ? nextLabClass([...events.values()], taskTypes, target.id, new Date(form.startTime), editing || undefined) : undefined
          if (next) { setAcceptance(localDateTime(new Date(next.startTime))); setMessage('已填入下次实验课的当前开始时间；调课后可手动修改') } else setMessage('没有找到下次实验课，请填写验收截止时间')
        }}>填入下次实验课时间</button></>}
        {!hasReport && <div className="space-y-3 rounded-xl bg-sky-50 p-3 dark:bg-sky-950/30">
          <label className="flex min-h-11 items-center gap-2 font-medium"><input type="checkbox" checked={addReport} onChange={e => setAddReport(e.target.checked)} />同时添加实验报告截止时间</label>
          {addReport && <>
            <label className="block">报告截止规则<select aria-label="报告截止规则" className="workspace-input w-full" value={reportMode} onChange={e => setReportMode(e.target.value as typeof reportMode)}><option value="after_days">实验结束后若干天</option><option value="weekday">下一个指定星期</option><option value="manual">手动指定时间</option></select></label>
            {reportMode === 'manual' ? <label className="block">新增报告截止时间<input required type="datetime-local" className="workspace-input w-full" value={report} onChange={e => setReport(e.target.value)} /></label> : <div className="grid grid-cols-2 gap-2">
              {reportMode === 'after_days' ? <label>实验结束后天数<input required type="number" min={0} max={365} step={1} className="workspace-input w-full" value={reportDays} onChange={e => setReportDays(Number(e.target.value))} /></label> : <label>截止星期<select aria-label="截止星期" className="workspace-input w-full" value={reportWeekday} onChange={e => setReportWeekday(Number(e.target.value))}>{['日', '一', '二', '三', '四', '五', '六'].map((d, i) => <option key={i} value={i}>星期{d}</option>)}</select></label>}
              <label>截止时刻<input required type="time" className="workspace-input w-full" value={reportTime} onChange={e => setReportTime(e.target.value)} /></label>
            </div>}
            <label className="block">本次报告编号（可选）<input aria-label="本次报告编号" type="number" min={0} max={100000} step={1} className="workspace-input w-full" placeholder="留空沿用报告编号规则" value={reportNumber} onChange={e => setReportNumber(e.target.value)} /></label>
            <p aria-live="polite" className="text-xs text-sky-700 dark:text-sky-300">{reportError ? '请填写实验时间并检查截止规则' : `本次报告截止：${new Date(reportPreview).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}（北京时间）`}</p>
            <p className="text-xs text-slate-500">每周重复时逐次计算，实验报告单独成行，编号独立于实验课，可独立标记提交。</p>
          </>}
        </div>}
      </div>}
      {related.length > 0 && <div className="assignment-form-wide"><p className="text-xs text-slate-500">同一次实验的其他事项</p>{related.map(e => <button type="button" key={e.id} className="workspace-button mr-1 mt-1" onClick={() => edit(e)}>{courseTaskKind(e, taskTypes)} · {courseTaskStatus(e, courseTaskKind(e, taskTypes)!, new Date())}</button>)}</div>}
      <label>提交方式<input className="workspace-input" placeholder="如：课堂提交 / 在线平台" value={form.submission} onChange={e => setForm({ ...form, submission: e.target.value })} /></label>
      <label>提交链接<input type="url" className="workspace-input" value={form.link} onChange={e => setForm({ ...form, link: e.target.value })} /></label>
      <label>作业 / 实验内容<textarea aria-label="作业 / 实验内容" className="workspace-input" value={form.content} onChange={e => setForm({ ...form, content: e.target.value })} /></label>
      <label>备注<textarea aria-label="备注" className="workspace-input" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></label>
      <div className="flex flex-wrap gap-2 assignment-form-wide assignment-form-actions"><button disabled={busy} className="workspace-button primary">保存任务</button>{editing && <>
        <button type="button" className="workspace-button" onClick={() => { setEditing(null); setForm(empty); setMode(null) }}>取消编辑</button>
        {form.link && (() => { try { return <a className="workspace-button" target="_blank" rel="noreferrer" href={safeSubmissionLink(form.link)}>打开提交链接</a> } catch { return null } })()}
      </>}</div>
      {message && <p role="status" className="assignment-form-wide text-sm text-indigo-600">{message}</p>}
    </form></AppPanel>}
    {mode === 'table' && <AppPanel title="从表格获取" onClose={() => setMode(null)}><section className="space-y-3">
      <h3 className="font-semibold">从表格批量获取任务与提交链接</h3>
      <p className="text-xs text-slate-500">支持 XLSX、XLS、CSV 或粘贴表格。表头：课程、名称、截止日期、类别、开始时间、编号、实验关联编号、提交链接、提交方式、内容、备注。编号列或任务名称中的疑似次数将弹窗确认后导入。类别为实验课、实验验收、实验报告、作业或考试；实验课和考试须填开始时间，截止日期填写结束时间。同一次实验可使用相同关联编号。同名事项需填写类别；仅更新链接时可省略时间。</p>
      <input aria-label="导入任务表格" type="file" accept=".xlsx,.xls,.csv" onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void run(async () => { if (file.size > 10 * 1024 * 1024) throw new Error('表格请小于 10 MB'); await prepare(await file.arrayBuffer()) }) }} />
      <textarea aria-label="粘贴任务表格" className="workspace-input" rows={3} placeholder={'课程\t名称\t截止日期\t提交链接'} value={paste} onChange={e => setPaste(e.target.value)} />
      <button disabled={busy || !paste.trim()} className="workspace-button" onClick={() => void run(() => prepare(paste))}>预览粘贴内容</button>
      {preview && <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><h4>导入预览 · {preview.rows.length} 项</h4><div className="max-h-52 overflow-auto">{preview.rows.map((r, i) => <p key={i} className="py-1 text-xs break-all">{r.course} / {r.name} · {r.deadline || '保留截止时间'}{r.confirmedNumber !== undefined ? ` · 编号 ${r.confirmedNumber}` : ''} · {r.link || '无链接'}</p>)}</div><button disabled={busy} className="workspace-button primary" onClick={() => void run(async () => { await applyActions(preview.actions, preview.revision); setMessage(`已导入 ${preview.rows.length} 项，可整体撤销`); setPreview(null) })}>应用到事件链</button><button className="workspace-button" onClick={() => setPreview(null)}>取消</button></div>}
      {message && <p role="status" className="text-sm text-indigo-600">{message}</p>}
    </section></AppPanel>}
    {numberReview && <TaskNumberImportPanel rows={numberReview.rows} suggestions={numberReview.suggestions} onClose={() => setNumberReview(null)} onConfirm={async rows => { setPreview({ rows, actions: assignmentActions(numberReview.snapshot, rows), revision: numberReview.revision }); setNumberReview(null) }} />}
    {!mode && message && <p role="status" className="text-sm text-indigo-600 dark:text-indigo-300">{message}</p>}
  </div>
}
