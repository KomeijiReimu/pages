import Darkmode from "./Darkmode"
import Search from "./Search"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { concatenateResources } from "../util/resources"
import styles from "./styles/floatingControls.scss"

const DarkmodeButton = Darkmode()
const SearchButton = Search()

const backToTopScript = `
(() => {
  const scriptFlag = "data-komei-floating-controls-bound"
  const existingController = window.__komeiBackToTopController
  if (existingController) {
    existingController.refresh()
    return
  }

  document.documentElement.setAttribute(scriptFlag, "true")

  const SHOW_SCROLL_Y = 420
  const HIDE_SCROLL_Y = 220
  let frame = 0
  let buttons = []
  let visibleState = false
  let refreshPending = false
  let placeControls

  const prefersReducedMotion = () =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false

  const hideButton = (button) => {
    button.classList.remove("is-visible")
    button.removeAttribute("data-komei-hide-pending")
    button.setAttribute("aria-hidden", "true")
    button.tabIndex = -1
  }

  const showButton = (button) => {
    button.removeAttribute("data-komei-hide-pending")
    button.classList.add("is-visible")
    button.setAttribute("aria-hidden", "false")
    button.tabIndex = 0
  }

  const applyBackToTopState = (visible, force = false) => {
    if (!force && visibleState === visible) return
    visibleState = visible
    const activeElement = document.activeElement

    for (const button of buttons) {
      if (visible) {
        showButton(button)
      } else if (activeElement === button) {
        button.setAttribute("data-komei-hide-pending", "true")
      } else {
        hideButton(button)
      }
    }
  }

  const refreshButtons = () => {
    buttons = [...document.querySelectorAll("[data-komei-back-to-top]")].filter(
      (button) => button instanceof HTMLButtonElement,
    )
    if (buttons.length === 0) {
      if (frame) window.cancelAnimationFrame(frame)
      frame = 0
      refreshPending = false
      return
    }
    refreshPending = true
    requestUpdate()
  }

  const updateBackToTop = () => {
    frame = 0
    if (buttons.length === 0) return
    const scrollY = window.scrollY || 0
    const force = refreshPending
    refreshPending = false
    const threshold = force || !visibleState ? SHOW_SCROLL_Y : HIDE_SCROLL_Y
    applyBackToTopState(scrollY > threshold, force)
    placeControls?.(scrollY)
  }

  const requestUpdate = () => {
    if (frame || buttons.length === 0) return
    frame = window.requestAnimationFrame(updateBackToTop)
  }

  document.addEventListener("click", (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const button = target.closest("[data-komei-back-to-top]")
    if (!(button instanceof HTMLButtonElement)) return

    event.preventDefault()
    if (event instanceof MouseEvent && event.detail > 0) button.blur()
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" })
  })

  document.addEventListener("focusout", (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const button = target.closest("[data-komei-back-to-top]")
    if (!(button instanceof HTMLButtonElement)) return
    if (button.hasAttribute("data-komei-hide-pending") && !visibleState) {
      hideButton(button)
      requestUpdate()
    }
  })

  window.addEventListener("scroll", requestUpdate, { passive: true })
  window.addEventListener("resize", requestUpdate, { passive: true })
  document.addEventListener("nav", () => {
    refreshButtons()
    const button = buttons[0]
    const tools = button?.closest(".komei-floating-controls")
    const home = tools?.parentElement
    const nav = home?.querySelector(".komei-top-nav")
    if (!nav) return

    // One set of controls, in keyboard order beside the brand or outside the
    // sticky/contained header. Share the scroll frame and the nav's thresholds.
    const compact = window.matchMedia("(max-width: 1200px)")
    let docked = false
    placeControls = (y) => {
      const next = compact.matches &&
        (docked ? y > 40 || button.hasAttribute("data-komei-hide-pending") : y >= 56)
      const parent = !compact.matches ? home : next ? document.body : nav.parentElement
      if (tools.parentElement === parent) return
      // Reparenting an open dialog would remove it from the browser's top layer.
      if (document.documentElement.matches("[data-search-open], [data-reader-drawer-open]")) return
      docked = next
      const active = document.activeElement
      const keepFocus = tools.contains(active)
      tools.toggleAttribute("data-docked", docked)
      if (parent === nav.parentElement) nav.before(tools)
      else parent.append(tools)
      if (keepFocus) active.focus({ preventScroll: true })
    }
    document.addEventListener("close", requestUpdate, true)
    window.addCleanup(() => {
      placeControls = undefined
      document.removeEventListener("close", requestUpdate, true)
      tools.removeAttribute("data-docked")
      if (tools.parentElement !== home) home.append(tools)
    })
  })
  window.addEventListener("pageshow", refreshButtons)
  window.addEventListener("pagehide", () => {
    if (frame) window.cancelAnimationFrame(frame)
    frame = 0
    refreshPending = false
  })

  window.__komeiBackToTopController = { refresh: refreshButtons }
  refreshButtons()
})()
`

const FloatingControls: QuartzComponent = (props: QuartzComponentProps) => {
  return (
    <aside class="komei-floating-controls" aria-label="全局页面控制">
      <SearchButton {...props} />
      <DarkmodeButton {...props} />
      <button
        type="button"
        class="komei-back-to-top"
        data-komei-back-to-top
        aria-label="回到页面开头"
        aria-hidden="true"
        tabIndex={-1}
      >
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M12 19V5" />
          <path d="m6.5 10.5 5.5-5.5 5.5 5.5" />
        </svg>
      </button>
    </aside>
  )
}

FloatingControls.beforeDOMLoaded = concatenateResources(
  DarkmodeButton.beforeDOMLoaded,
  backToTopScript,
)
FloatingControls.afterDOMLoaded = SearchButton.afterDOMLoaded
FloatingControls.css = concatenateResources(DarkmodeButton.css, SearchButton.css, styles)

export default (() => FloatingControls) satisfies QuartzComponentConstructor
