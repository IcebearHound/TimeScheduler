import { lazy, Suspense, useEffect, useState } from 'react'
import useUIStore from '../stores/uiStore'
import ConflictDialog from '../components/ConflictDialog'
import DialogModal from '../components/DialogModal'
import ToastContainer from '../components/ToastContainer'
import DebugOverlay from '../components/DebugOverlay'
import NotificationPermissionPrompt from '../components/NotificationPermissionPrompt'
import useAccountDialogStore from '../stores/accountDialogStore'
import LoadingState from '../components/LoadingState'

const AccountSyncDialog = lazy(() => import('../components/AccountSyncDialog'))
const AgentWindow = lazy(() => import('../components/AgentWindow'))
const SettingsPanel = lazy(() => import('../components/SettingsPanel'))
const MobileToolsPanel = lazy(() => import('../components/MobileToolsPanel'))
const SearchDialog = lazy(() => import('../components/SearchDialog'))
const EventModal = lazy(() => import('../components/EventModal'))
const CourseImportModal = lazy(() => import('../components/CourseImportModal'))
const TypeManagerModal = lazy(() => import('../components/TypeManagerModal'))
const WelcomeGuide = lazy(() => import('../components/WelcomeGuide'))
const TodoModal = lazy(() => import('../components/TodoModal'))

export default function AppOverlays() {
  const accountOpen = useAccountDialogStore(s => !!s.provider)
  const agentOpen = useUIStore(s => s.isAgentOpen)
  const [agentMounted, setAgentMounted] = useState(agentOpen)
  useEffect(() => { if (agentOpen) setAgentMounted(true) }, [agentOpen])
  const isSettingsOpen = useUIStore(s => s.isSettingsOpen)
  const isMobileToolsOpen = useUIStore(s => s.isMobileToolsOpen)
  const isSearchOpen = useUIStore(s => s.isSearchOpen)
  const eventPanelOpen = useUIStore(s => s.isEventPanelOpen)
  const importPanelOpen = useUIStore(s => s.isImportDialogOpen)
  const isConflictDialogOpen = useUIStore((s) => s.isConflictDialogOpen)
  const setIsConflictDialogOpen = useUIStore((s) => s.setIsConflictDialogOpen)
  const conflictConflicts = useUIStore((s) => s.conflictConflicts)
  const setConflictConflicts = useUIStore((s) => s.setConflictConflicts)
  const isTypeManagerOpen = useUIStore((s) => s.isTypeManagerOpen)
  const setIsTypeManagerOpen = useUIStore((s) => s.setIsTypeManagerOpen)
  const typeToEditId = useUIStore((s) => s.typeToEditId)
  const dialogConfig = useUIStore((s) => s.dialogConfig)
  const closeDialog = useUIStore((s) => s.closeDialog)
  const isWelcomeGuideOpen = useUIStore((s) => s.isWelcomeGuideOpen)
  const setIsWelcomeGuideOpen = useUIStore((s) => s.setIsWelcomeGuideOpen)
  const isNotificationPromptOpen = useUIStore((s) => s.isNotificationPromptOpen)
  const setIsNotificationPromptOpen = useUIStore((s) => s.setIsNotificationPromptOpen)
  const isTodoModalOpen = useUIStore((s) => s.isTodoModalOpen)
  const setIsTodoModalOpen = useUIStore((s) => s.setIsTodoModalOpen)
  const showDebugPanel = useUIStore((s) => s.showDebugPanel)

  return (
    <Suspense fallback={<div className="feature-loading"><LoadingState /></div>}>
      {accountOpen && <AccountSyncDialog />}
      {(agentMounted || agentOpen) && <AgentWindow />}
      {isSettingsOpen && <SettingsPanel />}
      {isMobileToolsOpen && <MobileToolsPanel />}
      {isSearchOpen && <SearchDialog onClose={() => useUIStore.getState().setIsSearchOpen(false)} />}
      {eventPanelOpen && <EventModal />}
      {importPanelOpen && <CourseImportModal />}
      {isConflictDialogOpen && conflictConflicts.length > 0 && (
        <ConflictDialog conflicts={conflictConflicts}
          onClose={() => { setConflictConflicts([]); setIsConflictDialogOpen(false) }}
          onResolve={() => { setConflictConflicts([]); setIsConflictDialogOpen(false) }} />
      )}
      {isTypeManagerOpen && <TypeManagerModal editTypeId={typeToEditId} onClose={() => { setIsTypeManagerOpen(false); useUIStore.getState().setTypeToEditId(null) }} />}
      {dialogConfig && <DialogModal config={dialogConfig} onClose={closeDialog} />}
      <ToastContainer />
      {import.meta.env.DEV && showDebugPanel && <DebugOverlay />}
      {isWelcomeGuideOpen && <WelcomeGuide onClose={() => setIsWelcomeGuideOpen(false)} />}
      {isNotificationPromptOpen && <NotificationPermissionPrompt onClose={() => setIsNotificationPromptOpen(false)} />}
      {isTodoModalOpen && <TodoModal onClose={() => setIsTodoModalOpen(false)} />}
    </Suspense>
  )
}
