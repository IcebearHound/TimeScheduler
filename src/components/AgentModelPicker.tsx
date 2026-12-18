import { useId, useState } from 'react'
import { aiModelSuggestions, reasoningEfforts, reasoningModel, reasoningModels, selectModel, type ModelSelection } from '../integrations/aiPresets'

type Props = ModelSelection & {
  preset?: string
  provider?: string
  savedModels?: string[]
  disabled?: boolean
  compact?: boolean
  onChange: (selection: ModelSelection) => void
}

export default function AgentModelPicker({ preset, provider, model, reasoningEffort, savedModels = [], disabled, compact, onChange }: Props) {
  const list = useId()
  const openAI = preset === 'openai'
  const compatible = preset === 'custom' && provider === 'openai'
  const options = [...new Set([...(aiModelSuggestions[compatible ? 'openai' : preset || ''] || []), ...savedModels])]
  const current = reasoningModel(provider, model)
  const selectedEffort = reasoningEffort ?? 'medium'
  const changeModel = (value: string) => onChange(selectModel(provider, value, reasoningEffort))
  const label = compact ? '当前模型' : '模型名称'
  // Keep focus when a longer custom ID passes through a known prefix such as gpt-4.1.
  const [typingId, setTypingId] = useState(false)
  const custom = typingId || !options.includes(model)
  const input = <input aria-label={openAI ? '自定义模型名称' : label} className="workspace-input" list={list}
    autoComplete="off" spellCheck={false} placeholder="输入模型 ID" disabled={disabled} value={model}
    onChange={e => { if (openAI) setTypingId(true); changeModel(e.target.value) }} />
  return <>
    {openAI ? <>
      <label className="col-span-full block">模型名称
        <select aria-label={label} className="workspace-input" disabled={disabled}
          value={custom ? '' : model} onChange={e => { setTypingId(!e.target.value); changeModel(e.target.value) }}>
          {options.map(id => <option key={id} value={id}>{reasoningModel(provider, id)?.label || id}</option>)}
          <option value="">自定义模型…</option>
        </select>
      </label>
      {custom && <div className="col-span-full">{input}</div>}
    </> : <label className="block">{compact ? '模型' : label}{input}</label>}
    <datalist id={list}>{options.map(id => <option key={id} value={id} />)}</datalist>
    {compatible && <div className="col-span-full grid grid-cols-2 gap-2">
      {reasoningModels.map(m => <button key={m.id} type="button" disabled={disabled} aria-pressed={current?.id === m.id}
        className="workspace-button text-xs aria-pressed:border-blue-500 aria-pressed:text-blue-600 dark:aria-pressed:text-blue-300"
        onClick={() => changeModel(m.id)}>{m.label}</button>)}
    </div>}
    {current && <div className="col-span-full flex items-center justify-between gap-2">
      <span>推理强度</span>
      <div role="group" aria-label="推理强度" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-950/60">
        {reasoningEfforts.map(effort => <button key={effort} type="button" disabled={disabled}
          aria-pressed={selectedEffort === effort}
          title={effort === 'medium' ? '适合日常查询和安排' : '适合复杂排期，可能需要更多时间和费用'}
          className={`min-h-8 min-w-14 rounded-lg px-3 text-sm font-medium transition-colors ${selectedEffort === effort
            ? 'bg-blue-600 text-white shadow-sm'
            : 'text-slate-600 hover:bg-white/60 dark:text-slate-300 dark:hover:bg-slate-800'}`}
          onClick={() => onChange({ model, reasoningEffort: effort })}>{effort === 'medium' ? '中' : '高'}</button>)}
      </div>
    </div>}
  </>
}
