const svgCopy =
  '<svg aria-hidden="true" height="16" viewBox="0 0 16 16" version="1.1" width="16" data-view-component="true"><path fill-rule="evenodd" d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 010 1.5h-1.5a.25.25 0 00-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 00.25-.25v-1.5a.75.75 0 011.5 0v1.5A1.75 1.75 0 019.25 16h-7.5A1.75 1.75 0 010 14.25v-7.5z"></path><path fill-rule="evenodd" d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0114.25 11h-7.5A1.75 1.75 0 015 9.25v-7.5zm1.75-.25a.25.25 0 00-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 00.25-.25v-7.5a.25.25 0 00-.25-.25h-7.5z"></path></svg>'
const svgCheck =
  '<svg aria-hidden="true" height="16" viewBox="0 0 16 16" version="1.1" width="16" data-view-component="true"><path fill-rule="evenodd" fill="rgb(63, 185, 80)" d="M13.78 4.22a.75.75 0 010 1.06l-7.25 7.25a.75.75 0 01-1.06 0L2.22 9.28a.75.75 0 011.06-1.06L6 10.94l6.72-6.72a.75.75 0 011.06 0z"></path></svg>'

function getCodeSource(codeBlock: HTMLElement): string {
  if (codeBlock.dataset.clipboard) {
    return JSON.parse(codeBlock.dataset.clipboard)
  }

  const lines = codeBlock.querySelectorAll<HTMLElement>(":scope > [data-line]")
  if (lines.length > 0) {
    return [...lines].map((line) => line.textContent ?? "").join("\n")
  }

  return codeBlock.textContent ?? ""
}

document.addEventListener("nav", () => {
  const els = document.getElementsByTagName("pre")
  for (let i = 0; i < els.length; i++) {
    if (els[i].querySelector(":scope > .clipboard-button")) continue

    const codeBlock = els[i].getElementsByTagName("code")[0]
    if (codeBlock) {
      const button = document.createElement("button")
      button.className = "clipboard-button"
      button.type = "button"
      button.innerHTML = svgCopy
      button.ariaLabel = "复制代码"
      button.setAttribute("aria-live", "polite")
      let feedback: number | undefined
      async function onClick() {
        // 点击时才读取源码，避免进入超长笔记时一次性触发所有代码块的 innerText 布局计算。
        const source = getCodeSource(codeBlock)
        window.clearTimeout(feedback)
        try {
          await navigator.clipboard.writeText(source)
          button.ariaLabel = "已复制"
          button.innerHTML = svgCheck
        } catch (error) {
          console.error(error)
          button.ariaLabel = "复制失败"
          button.innerHTML = svgCopy
        }
        feedback = window.setTimeout(() => {
          button.ariaLabel = "复制代码"
          button.innerHTML = svgCopy
        }, 2000)
      }
      button.addEventListener("click", onClick)
      window.addCleanup(() => {
        window.clearTimeout(feedback)
        button.removeEventListener("click", onClick)
        button.remove()
      })
      els[i].prepend(button)
    }
  }
})
