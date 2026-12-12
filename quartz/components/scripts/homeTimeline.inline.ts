document.addEventListener("nav", () => {
  const rail = document.querySelector<HTMLElement>("#komei-recent-rail")
  const controls = document.querySelector<HTMLElement>(".komei-post-cards__controls")
  if (!rail || !controls || rail.dataset.timelineBound) return
  rail.dataset.timelineBound = "true"

  const previous = controls.querySelector<HTMLButtonElement>('[data-step="prev"]')!
  const next = controls.querySelector<HTMLButtonElement>('[data-step="next"]')!
  const cards = Array.from(rail.querySelectorAll<HTMLElement>(".komei-post-card"))
  const track = rail.parentElement!
  const listeners = new AbortController()
  const { signal } = listeners

  // The native scroll position is the only state, including after a swipe or a resize.
  const sync = () => {
    const width = rail.scrollWidth
    const end = width - rail.clientWidth
    controls.hidden = end <= 1
    previous.disabled = rail.scrollLeft <= 1
    next.disabled = rail.scrollLeft >= end - 1
    track.toggleAttribute("data-scrollable", !controls.hidden)
    if (controls.hidden) return
    const left = Math.min(end, Math.max(0, rail.scrollLeft))
    track.style.setProperty("--rail-start", `${(left / width) * 100}%`)
    track.style.setProperty("--rail-span", String(rail.clientWidth / width))
  }
  const move = (key: string) => {
    const starts = cards.map((card) => card.offsetLeft)
    const end = rail.scrollWidth - rail.clientWidth
    const left = rail.scrollLeft
    let target: number
    switch (key) {
      case "ArrowLeft":
        target = starts.findLast((x) => x < left - 1) ?? 0
        break
      case "ArrowRight":
        target = starts.find((x) => x > left + 1) ?? end
        break
      case "Home":
        target = 0
        break
      case "End":
        target = end
        break
      default:
        return false
    }
    rail.scrollTo({
      left: Math.min(end, target),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    })
    return true
  }
  previous.addEventListener("click", () => move("ArrowLeft"), { signal })
  next.addEventListener("click", () => move("ArrowRight"), { signal })
  rail.addEventListener(
    "keydown",
    (event) => {
      if (
        event.target !== rail ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        controls.hidden
      )
        return
      if (move(event.key)) event.preventDefault()
    },
    { signal },
  )

  // Leave touch, trackpads, links and the scrollbar to the browser.
  let drag: { id: number; x: number; left: number } | undefined
  rail.addEventListener(
    "pointerdown",
    (event) => {
      if (event.pointerType !== "mouse" || event.button !== 0 || controls.hidden) return
      if (
        !(event.target instanceof Element) ||
        !event.target.closest(".komei-post-card") ||
        event.target.closest("a")
      )
        return
      drag = { id: event.pointerId, x: event.clientX, left: rail.scrollLeft }
      rail.setPointerCapture(event.pointerId)
    },
    { signal },
  )
  rail.addEventListener(
    "pointermove",
    (event) => {
      if (!drag || event.pointerId !== drag.id) return
      rail.dataset.dragging = "true"
      rail.scrollLeft = drag.left + drag.x - event.clientX
    },
    { signal },
  )
  rail.addEventListener(
    "lostpointercapture",
    () => {
      drag = undefined
      delete rail.dataset.dragging
    },
    { signal },
  )
  rail.addEventListener("scroll", sync, { passive: true, signal })
  const resize = new ResizeObserver(sync)
  resize.observe(rail)
  sync()
  window.addCleanup(() => {
    listeners.abort()
    resize.disconnect()
    delete rail.dataset.timelineBound
  })
})
