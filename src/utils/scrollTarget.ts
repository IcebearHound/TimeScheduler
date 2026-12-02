let pending: ReturnType<typeof setTimeout> | undefined

export function isJumping() {
  return pending !== undefined
}

export function cancelEventScroll() {
  clearTimeout(pending)
  pending = undefined
}

export function scrollToEventBlock(eventId: string) {
  cancelEventScroll()
  let tries = 0
  function tryScroll() {
    pending = undefined
    const el = document.getElementById(`event-${eventId}`)
    if (el) {
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    } else if (tries < 8) {
      tries++
      pending = setTimeout(tryScroll, 100)
    }
  }
  pending = setTimeout(tryScroll, 80)
}
