import { useState } from 'react'
import { ArrowUp } from 'lucide-react'

export default function AgentChoices({ choices, disabled, onReply }: { choices: string[]; disabled: boolean; onReply: (text: string) => void }) {
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState('')
  return <form className="agent-choices" aria-label="回答 Agent 追问" onSubmit={e => {
    e.preventDefault()
    const text = [selected, detail.trim()].filter(Boolean).join('\n补充：')
    if (text && !disabled) onReply(text)
  }}>
    <fieldset disabled={disabled}>
      <legend>选择一项，或填写自己的回答</legend>
      {[...choices, ''].map((choice, i) => <label key={i}>
        <input type="radio" name="agent-choice" checked={selected === choice} onChange={() => setSelected(choice)} />
        <span>{choice || '自行填写'}</span>
      </label>)}
      <textarea aria-label="补充说明" className="workspace-input" rows={2} value={detail}
        onChange={e => setDetail(e.target.value)} placeholder="补充时间、地点或其他要求…" />
      <button type="submit" className="agent-primary" disabled={!selected && !detail.trim()}><ArrowUp size={16} />提交回答</button>
    </fieldset>
  </form>
}
