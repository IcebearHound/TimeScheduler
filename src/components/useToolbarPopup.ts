import { useEffect, useRef, useState } from 'react'
import useDismissiblePanel from '../utils/useDismissiblePanel'

/** Disclosure that can be dismissed by click outside, Escape, or browser Back. */
export default function useToolbarPopup() {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }) }
  useDismissiblePanel(root, open, close)
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return { root, open, close, triggerProps: { ref: trigger, 'aria-expanded': open, onClick: () => setOpen(!open) } }
}
