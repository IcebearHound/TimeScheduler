import { useEffect, useRef, useState } from 'react'
import useUIStore from '../stores/uiStore'
import useEventStore from '../stores/eventStore'
import useEventGroupStore from '../stores/eventGroupStore'
import useLayoutStore from '../stores/layoutStore'
import usePersistenceStore from '../stores/persistenceStore'
import { startAutoSync } from '../integrations/autoSync'
import { startCalendarSync } from '../integrations/calendarSync'
import { getReminderMilliseconds } from '../utils/eventUtils'
import { buildCourseTaskSchedule } from '../utils/courseTaskSchedule'

/** Owns archive hydration, persistence, sync and browser effects, outside the workspace layout. */
export default function useAppRuntime() {
  const [initialized, setInitialized] = useState(false)
  const groupSize = useEventGroupStore(s => s.groups.size)
  const isMobile = useLayoutStore(s => s.isMobile)

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => { if (Object.keys(usePersistenceStore.getState().issues).length) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [])
  useEffect(() => {
    if (!initialized) return
    const u1 = useEventStore.subscribe((next, prev) => {
      if (next.events !== prev.events || next.eventChains !== prev.eventChains || next.eventTypes !== prev.eventTypes || next.semesterStartDate !== prev.semesterStartDate) next.save()
    })
    const u2 = useEventGroupStore.subscribe((next, prev) => {
      if (next.groups !== prev.groups || next.groupOrder !== prev.groupOrder || next.activeGroupId !== prev.activeGroupId) next.save()
    })
    return () => { u1(); u2() }
  }, [initialized])

  useEffect(() => {
    if (initialized && groupSize === 0) useEventGroupStore.getState().ensureActiveGroup()
  }, [groupSize, initialized])

  useEffect(() => {
    useEventStore.getState().load()
    useEventGroupStore.getState().load()
    if (useLayoutStore.getState().isMobile) {
      useUIStore.setState({ viewMode: 'day', calendarDayCount: 3 })
    }
    setInitialized(true)
  }, [])

  useEffect(() => {
    useUIStore.setState({ isLeftSidebarOpen: false, isRightPanelOpen: !isMobile, rightPanelExpanded: false })
  }, [isMobile])

  useEffect(() => {
    if (initialized) void startAutoSync().then(() => startCalendarSync())
  }, [initialized])

  // 主题初始化 + 跟随系统监听
  useEffect(() => {
    const store = useUIStore.getState()
    const mode = store.themeMode
    if (mode === 'dark') document.documentElement.classList.add('dark')
    else if (mode === 'light') document.documentElement.classList.remove('dark')
    else {
      if (window.matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.classList.add('dark')
      else document.documentElement.classList.remove('dark')
    }

    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = (e: MediaQueryListEvent) => {
      const currentMode = useUIStore.getState().themeMode
      if (currentMode === 'system') {
        if (e.matches) document.documentElement.classList.add('dark')
        else document.documentElement.classList.remove('dark')
      }
    }
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  const notifiedPermissionRef = useRef(false)

  useEffect(() => {
    if (!('Notification' in window)) return
    const interval = setInterval(() => {
      const store = useEventStore.getState()
      const now = new Date()
      const cutoff = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
      const events = store.getAllEvents()
      const schedule = buildCourseTaskSchedule(events, Array.from(store.eventTypes.values()), Array.from(store.eventChains.values()))
      for (const event of events) {
        if (schedule.entries.get(event.id)?.skipped) continue
        if (new Date(event.startTime) > cutoff) continue
        for (const reminder of event.reminders) {
          if (!reminder.enabled || reminder.notified) continue
          const ms = getReminderMilliseconds(reminder.time)
          if (ms === null) continue
          const rt = new Date(new Date(event.startTime).getTime() - ms)
          const diff = rt.getTime() - now.getTime()
          if (diff <= 0 && diff > -60000) {
            if (Notification.permission === 'granted') {
              new Notification(`提醒: ${event.name}`, {
                body: `${new Date(event.startTime).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`,
                tag: event.id,
              })
              store.updateEvent(event.id, {
                reminders: event.reminders.map(r => r.id === reminder.id ? { ...r, notified: true } : r),
              })
            } else if (Notification.permission === 'default' && !notifiedPermissionRef.current) {
              notifiedPermissionRef.current = true
              useUIStore.getState().addToast(
                '需要通知权限来发送事件提醒',
                '启用',
                () => { Notification.requestPermission() },
              )
            }
          }
        }
      }
    }, 30000)
    return () => clearInterval(interval)
  }, [])

  return initialized
}
