import * as XLSX from 'xlsx'
import { localDateTime, safeSubmissionLink, type AssignmentRow } from './assignmentTable'

const aliases: Record<Exclude<keyof AssignmentRow, 'confirmedNumber'>, string[]> = {
  course: ['课程', '课程名称', 'course'], name: ['名称', '作业名称', '实验名称', '任务', 'name'], deadline: ['截止日期', '截止时间', '验收截止日期', 'deadline'],
  kind: ['类别', '类型', 'kind'], link: ['提交链接', '链接', 'url', 'link'], submission: ['提交方式', 'submission'], content: ['内容', '作业内容', '实验内容', 'content'], notes: ['备注', 'notes'],
  startTime: ['开始时间', '上课时间', 'starttime'], labGroupId: ['实验关联编号', 'labgroupid'],
  numberText: ['编号', '序号', '次数', '第几次', '实验次数', '作业次数', 'number', 'sequence'],
}
export function readAssignmentWorkbook(workbook: XLSX.WorkBook): AssignmentRow[] {
  const result: AssignmentRow[] = []
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName]
    const data = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false })
    if (!data.length) continue
    const headers = data[0].map(x => String(x).trim().toLowerCase())
    const indices = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, headers.findIndex(h => names.includes(h))])) as Record<keyof AssignmentRow, number>
    if (indices.course < 0 || indices.name < 0) throw new Error(`${sheetName}：需要“课程”和“名称”表头`)
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1')
    data.slice(1).forEach((row, index) => {
      if (row.every(x => !String(x).trim())) return
      const item = Object.fromEntries(Object.keys(aliases).map(key => [key, String(row[indices[key as keyof AssignmentRow]] ?? '').trim()])) as unknown as AssignmentRow
      const linkCell = sheet[XLSX.utils.encode_cell({ r: range.s.r + index + 1, c: range.s.c + indices.link })]
      if (linkCell?.l?.Target) item.link = linkCell.l.Target
      for (const field of ['deadline', 'startTime'] as const) {
        const column = indices[field] ?? -1
        const cell = column >= 0 ? sheet[XLSX.utils.encode_cell({ r: range.s.r + index + 1, c: range.s.c + column })] : undefined
        if (cell?.t === 'n') {
          const d = XLSX.SSF.parse_date_code(cell.v, { date1904: !!workbook.Workbook?.WBProps?.date1904 })
          if (d) item[field] = `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}T${String(d.H).padStart(2, '0')}:${String(d.M).padStart(2, '0')}`
        } else if (cell?.v instanceof Date) item[field] = localDateTime(cell.v)
      }
      if (!item.course || !item.name) throw new Error(`${sheetName} 第 ${index + 2} 行：课程和名称不能为空`)
      item.link = safeSubmissionLink(item.link)
      result.push(item)
    })
  }
  if (!result.length || result.length > 100) throw new Error('请导入 1–100 行任务')
  return result
}

export function parseAssignmentWorkbook(source: ArrayBuffer | string) {
  return readAssignmentWorkbook(XLSX.read(source, { type: typeof source === 'string' ? 'string' : 'array' }))
}
