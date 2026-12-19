import type { EventType } from '../types/event'
import { ensureDefaultTaskTypes } from './defaultTaskTypes'

export const initialSemesterStart = () => new Date(2026, 7, 31)

export function initialEventTypes(): EventType[] {
  return ensureDefaultTaskTypes([
    { id: 'type-course', name: '课程', emoji: '📚', category: 'course', color: '#3B82F6', propertyFields: [{ name: '地点', icon: 'MapPin' }, { name: '授课老师', icon: 'User' }, { name: '课序号', icon: 'BookOpen' }] },
    { id: 'type-exam', name: '考试', emoji: '📝', category: 'exam', color: '#EF4444', propertyFields: [{ name: '地点', icon: 'MapPin' }, { name: '考试形式', icon: 'BookOpen' }, { name: '监考老师', icon: 'User' }] },
    { id: 'type-lab', name: '实验', emoji: '🔬', category: 'lab', color: '#10B981', propertyFields: [{ name: '地点', icon: 'MapPin' }, { name: '实验指导老师', icon: 'User' }, { name: '实验内容', icon: 'BookOpen' }] },
  ])
}
