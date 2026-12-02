import AppOverlays from './app/AppOverlays'
import PlannerWorkspace from './app/PlannerWorkspace'
import useAppRuntime from './app/useAppRuntime'
import KeyboardShortcuts from './components/KeyboardShortcuts'
import LoadingState from './components/LoadingState'
import PanelNavigation from './components/PanelNavigation'

export default function App() {
  const ready = useAppRuntime()
  if (!ready) return <div className="h-screen"><LoadingState label="正在读取日程…" /></div>

  return <div className="app-shell flex h-screen flex-col">
    <PanelNavigation />
    <KeyboardShortcuts />
    <PlannerWorkspace />
    <AppOverlays />
  </div>
}
