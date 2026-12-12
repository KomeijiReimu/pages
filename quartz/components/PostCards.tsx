import { FullSlug, resolveRelative } from "../util/path"
import { homeExcerpt } from "../util/homeExcerpt"
import {
  getKomeiCategoryLabel,
  getKomeiFolderTitle,
  KomeiSectionCopy,
  isKomeiPostFile,
  komeijireimuConfig,
} from "../komeijireimu.config"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { Date, getDate } from "./Date"
import { byDateAndAlphabetical, shouldDisablePopover } from "./PageList"
// @ts-ignore Quartz bundles inline scripts as strings.
import script from "./scripts/homeTimeline.inline"

type Options = {
  limit?: number
  variant?: "cards" | "timeline"
}

function getPostFiles({ allFiles, cfg }: QuartzComponentProps) {
  return allFiles.filter(isKomeiPostFile).slice().sort(byDateAndAlphabetical(cfg))
}

export default ((opts?: Options) => {
  const PostCards: QuartzComponent = (props: QuartzComponentProps) => {
    const limit = opts?.limit ?? 6
    const variant = opts?.variant ?? "cards"
    const posts = getPostFiles(props).slice(0, limit)
    const copy: KomeiSectionCopy =
      variant === "timeline"
        ? komeijireimuConfig.homepage.sections.posts.timeline
        : komeijireimuConfig.homepage.sections.posts.cards
    const latestPost = posts[0]

    return (
      <section
        class={`komei-post-cards komei-post-cards--${variant}`}
        id="recent-updates"
        aria-labelledby="komei-posts-title"
      >
        <div class="komei-section-heading">
          <div>
            {copy.eyebrow && <p>{copy.eyebrow}</p>}
            <h2 id="komei-posts-title">{copy.title}</h2>
            {copy.description && <span>{copy.description}</span>}
          </div>
          {variant === "timeline" && (
            <>
              <div class="komei-section-heading__meta" aria-label="最近文章摘要">
                <span>{posts.length} 篇</span>
                {latestPost?.dates && (
                  <span>
                    最近更新{" "}
                    <Date date={getDate(props.cfg, latestPost)!} locale={props.cfg.locale} />
                  </span>
                )}
              </div>
              <a
                class="internal komei-post-cards__all"
                href={resolveRelative(props.fileData.slug!, "posts/all/index" as FullSlug)}
              >
                全部文章
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20">
                  <path d="M2.5 10h15m-5-5 5 5-5 5" />
                </svg>
              </a>
              {posts.length > 1 && (
                <div
                  class="komei-post-cards__controls"
                  role="group"
                  aria-label="浏览最近文章"
                  hidden
                >
                  {(["prev", "next"] as const).map((direction) => (
                    <button
                      type="button"
                      data-step={direction}
                      aria-controls="komei-recent-rail"
                      aria-label={direction === "prev" ? "上一篇文章" : "下一篇文章"}
                    >
                      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20">
                        <path
                          d={
                            direction === "prev"
                              ? "M12.5 4.5 7 10l5.5 5.5"
                              : "M7.5 4.5 13 10l-5.5 5.5"
                          }
                        />
                      </svg>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        {posts.length > 0 ? (
          <div class={variant === "timeline" ? "komei-post-timeline" : undefined}>
            <div
              id={variant === "timeline" ? "komei-recent-rail" : undefined}
              class={variant === "timeline" ? "komei-post-timeline__scroll" : undefined}
              data-komei-post-timeline-scroll={variant === "timeline" ? "true" : undefined}
              tabIndex={variant === "timeline" ? 0 : undefined}
              role={variant === "timeline" ? "region" : undefined}
              aria-label={variant === "timeline" ? copy.title : undefined}
            >
              <div class="komei-post-cards__grid">
                {posts.map((post, index) => {
                  const title = post.frontmatter?.title ?? post.slug
                  const description = homeExcerpt(post)
                  const [root, category, page] = post.slug!.split("/")
                  const topic =
                    root === "notes" && page
                      ? getKomeiCategoryLabel(category).label
                      : getKomeiFolderTitle(root)
                  const tags = post.frontmatter?.tags ?? []
                  const href = resolveRelative(props.fileData.slug!, post.slug as FullSlug)

                  return (
                    <article class="komei-post-card">
                      {variant === "timeline" && (
                        <div class="komei-post-card__rail" aria-hidden="true">
                          <span />
                        </div>
                      )}
                      <div class="komei-post-card__body">
                        <span class="komei-post-card__index" aria-hidden="true">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <p class="komei-post-card__meta">
                          {post.dates ? (
                            <Date date={getDate(props.cfg, post)!} locale={props.cfg.locale} />
                          ) : (
                            "无日期"
                          )}
                          <span class="komei-post-card__topic">{topic}</span>
                        </p>
                        <h3>
                          <a
                            class="internal"
                            href={href}
                            data-no-popover={shouldDisablePopover(post) ? "true" : undefined}
                          >
                            {title}
                          </a>
                        </h3>
                        {description && <p>{description}</p>}
                        {tags.length > 0 && (
                          <ul class="komei-post-card__tags">
                            {tags.slice(0, variant === "timeline" ? 2 : 3).map((tag) => (
                              <li>
                                <a
                                  class="internal tag-link"
                                  href={resolveRelative(
                                    props.fileData.slug!,
                                    `tags/${tag}` as FullSlug,
                                  )}
                                >
                                  {tag}
                                </a>
                              </li>
                            ))}
                          </ul>
                        )}
                        {copy.actionLabel && variant !== "timeline" && (
                          <a
                            class="internal komei-post-card__readmore"
                            href={href}
                            aria-label={`${copy.actionLabel}：${title}`}
                          >
                            {copy.actionLabel}
                          </a>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            </div>
          </div>
        ) : (
          <p class="komei-empty-state">{komeijireimuConfig.homepage.sections.posts.empty}</p>
        )}
      </section>
    )
  }

  if (opts?.variant === "timeline") PostCards.afterDOMLoaded = script
  return PostCards
}) satisfies QuartzComponentConstructor<Options | undefined>
