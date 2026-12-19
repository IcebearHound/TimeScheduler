import { useEffect, useRef, useState } from 'react'
import useAgentHistory, { type AgentThread } from '../../stores/agentHistoryStore'
import { loadAIProfiles, saveAIProfiles, type AIProfile, type AIProfiles } from '../../integrations/browserAI'
import { modelLabel, selectModel, type ModelSelection } from '../../integrations/aiPresets'

export function useAgentModels(thread: AgentThread) {
  const [configs, setConfigs] = useState<AIProfiles>({ profiles: [], activeId: '' })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const choices = useRef(new Map<string, ModelSelection>())
  const update = useAgentHistory(s => s.updateThread)
  const profile = configs.profiles.find(p => p.id === (thread.profileId || configs.activeId))
  const local = !profile || !!thread.localOnly
  const selection = profile ? selectModel(profile.provider,
    thread.profileId === profile.id ? thread.model ?? profile.model : profile.model,
    thread.profileId === profile.id ? thread.reasoningEffort ?? profile.reasoningEffort : profile.reasoningEffort,
  ) : { model: '', reasoningEffort: undefined }

  useEffect(() => {
    let current = true
    loadAIProfiles().then(data => {
      if (current) setConfigs(data)
    }).catch(() => {
      if (current) setError('无法读取已保存的 API 配置。请检查浏览器存储权限后刷新。本地助手仍可使用。')
    }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [])

  useEffect(() => {
    choices.current.clear()
    if (loading || error || thread.profileId) return
    // A conversation started locally must stay local when another thread
    // subsequently connects a provider and changes the global default.
    update(thread.id, profile ? { profileId: profile.id, ...selectModel(profile.provider, profile.model, profile.reasoningEffort) } : { localOnly: true })
  }, [thread.id, loading, error])

  const changeModel = (choice: ModelSelection) => {
    if (!profile) return
    choices.current.set(profile.id, choice)
    update(thread.id, { ...choice, profileId: profile.id })
  }

  const activate = (p: AIProfile, defaults = false) => {
    const saved = !defaults && choices.current.get(p.id)
    update(thread.id, {
      localOnly: false, profileId: p.id,
      ...(saved || selectModel(p.provider, p.model, p.reasoningEffort)),
    })
  }

  const selectProfile = (id: string) => {
    const next = configs.profiles.find(p => p.id === id)
    if (!next) return
    if (profile) choices.current.set(profile.id, selection)
    activate(next)
    if (configs.activeId !== id) {
      const data = { ...configs, activeId: id }
      setConfigs(data)
      void saveAIProfiles(data).catch(() => setError('默认 API 保存失败，请检查浏览器存储权限。'))
    }
  }

  const save = async (data: AIProfiles, saved?: AIProfile) => {
    await saveAIProfiles(data)
    setConfigs(data)
    if (saved) {
      choices.current.delete(saved.id)
      activate(saved, true)
    } else if (profile && !data.profiles.some(p => p.id === profile.id)) {
      // Deleting credentials must not silently route the next message elsewhere.
      update(thread.id, { localOnly: true, profileId: undefined, model: undefined, reasoningEffort: undefined })
    }
  }

  return {
    configs, loading, error, profile, selection, local, selectProfile, changeModel, save,
    label: local ? '本地助手' : modelLabel(profile?.provider, selection) || '选择模型',
    useLocal: () => update(thread.id, { localOnly: true }),
    setOmitCalendar: (omitCalendar: boolean) => update(thread.id, { omitCalendar }),
  }
}
export type AgentModels = ReturnType<typeof useAgentModels>
