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
      <label className="block">{label}
        <select aria-label={label} className="workspace-input" disabled={disabled}
          value={custom ? '' : model} onChange={e => { setTypingId(!e.target.value); changeModel(e.target.value) }}>
          {options.map(id => <option key={id} value={id}>{reasoningModel(provider, id)?.label || id}</option>)}
          <option value="">自定义模型…</option>
        </select>
      </label>
      {custom && <div>{input}</div>}
    </> : <label className="block">{label}{input}</label>}
    <datalist id={list}>{options.map(id => <option key={id} value={id} />)}</datalist>
    {compatible && <div className="agent-segments">
      {reasoningModels.map(m => <button key={m.id} type="button" disabled={disabled} aria-pressed={current?.id === m.id}
        onClick={() => changeModel(m.id)}>{m.label}</button>)}
    </div>}
    {current && <div className="agent-effort">
      <span>推理强度</span>
      <div role="group" aria-label="推理强度" className="agent-segments">
        {reasoningEfforts.map(effort => <button key={effort} type="button" disabled={disabled}
          aria-pressed={selectedEffort === effort}
          title={effort === 'medium' ? '适合日常查询和安排' : '适合复杂排期，可能需要更多时间和费用'}
          onClick={() => onChange({ model, reasoningEffort: effort })}>{effort === 'medium' ? '中' : '高'}</button>)}
      </div>
    </div>}
  </>
}
