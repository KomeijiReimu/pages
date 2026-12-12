import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import style from "./styles/search.scss"
// @ts-ignore
import script from "./scripts/search.inline"
import { classNames } from "../util/lang"
import { i18n } from "../i18n"

export interface SearchOptions {
  enablePreview: boolean
}

const defaultOptions: SearchOptions = {
  enablePreview: true,
}

export default ((userOpts?: Partial<SearchOptions>) => {
  const Search: QuartzComponent = ({ displayClass, cfg }: QuartzComponentProps) => {
    const opts = { ...defaultOptions, ...userOpts }
    const { title, searchBarPlaceholder } = i18n(cfg.locale).components.search
    const magnifier = (
      <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20" width="20" height="20">
        <g class="search-path" fill="none" stroke="currentColor" stroke-width="1.65">
          <path stroke-linecap="round" d="m18 18-5.2-5.2" />
          <circle cx="8.4" cy="8.4" r="6.4" />
        </g>
      </svg>
    )
    return (
      <div class={classNames(displayClass, "search")}>
        <button
          type="button"
          class="search-button"
          aria-label={title}
          aria-haspopup="dialog"
          aria-expanded="false"
        >
          {magnifier}
          <p>{title}</p>
        </button>
        <dialog class="search-container" aria-label={title} aria-modal="true">
          <div class="search-space">
            <div class="search-field">
              {magnifier}
              <input
                autocomplete="off"
                class="search-bar"
                name="search"
                type="search"
                aria-label={searchBarPlaceholder}
                placeholder={searchBarPlaceholder}
              />
              <button class="search-close" type="button" aria-label="关闭搜索">
                关闭
              </button>
            </div>
            <div class="search-layout" data-preview={opts.enablePreview}></div>
          </div>
        </dialog>
      </div>
    )
  }

  Search.afterDOMLoaded = script
  Search.css = style

  return Search
}) satisfies QuartzComponentConstructor
