import { resolveRelative } from "../util/path"
import { trieFromAllFiles } from "../util/ctx"
import { getDocumentFamily } from "../util/documentFamily"
import {
  KomeiSectionCopy,
  getKomeiCategoryLabel,
  getKomeiFolderTitle,
  isKomeiSystemSlug,
  komeijireimuConfig,
} from "../komeijireimu.config"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"

type Options = {
  variant?: "cards" | "directory"
}

function collectCategories({ ctx, allFiles }: QuartzComponentProps) {
  const trie = (ctx.trie ??= trieFromAllFiles(allFiles))
  const notes = trie.findNode(["notes"])

  return (notes?.children ?? [])
    .filter((node) => node.isFolder)
    .map((folder) => {
      const label = getKomeiCategoryLabel(folder.slugSegment)
      const family = getDocumentFamily(ctx, folder.slug)
      const pages = folder.children.filter(
        (node) => !node.isFolder && !isKomeiSystemSlug(node.slug),
      )
      // Only expose the next level, but count published notes throughout each branch.
      const subfolders = folder.children
        .filter((node) => node.isFolder)
        .map((node) => {
          const family = getDocumentFamily(ctx, node.slug)
          return {
            href: node.slug,
            title: family ? getKomeiFolderTitle(node.slug, node.data?.title) : node.displayName,
            family,
            count: node.entries().filter(([slug]) => !isKomeiSystemSlug(slug)).length,
          }
        })
        .filter((child) => child.count > 0)
        .sort((a, b) => a.title.localeCompare(b.title))

      return {
        href: folder.slug,
        title: family ? getKomeiFolderTitle(folder.slug, folder.data?.title) : label.label,
        family,
        accent: label.accent,
        description: label.description || folder.data?.frontmatter?.description,
        count: subfolders.reduce((sum, child) => sum + child.count, pages.length),
        subfolders,
        sample: subfolders.length
          ? subfolders.slice(0, 3).map((child) => child.title)
          : pages
              .filter((page) => page.slug !== family?.mainSlug)
              .slice(0, 2)
              .map((page) => page.displayName),
      }
    })
    .filter((category) => category.count > 0)
    .sort((a, b) => a.href.localeCompare(b.href))
}

export default ((opts?: Options) => {
  const CategoryOverview: QuartzComponent = (props: QuartzComponentProps) => {
    const { fileData } = props
    const categories = collectCategories(props)
    const variant = opts?.variant ?? "cards"
    const Title = variant === "directory" ? "h2" : "span"
    const copy: KomeiSectionCopy =
      variant === "directory"
        ? komeijireimuConfig.homepage.sections.categories.directory
        : komeijireimuConfig.homepage.sections.categories.cards
    const hasPageTitle = variant === "directory" && Boolean(fileData.frontmatter?.title)

    return (
      <section
        class={`komei-category-overview komei-category-overview--${variant}`}
        id="categories"
        aria-labelledby="komei-categories-title"
      >
        {hasPageTitle && (
          <span id="komei-categories-title" hidden>
            {fileData.frontmatter!.title}
          </span>
        )}
        <div class="komei-section-heading">
          {(!hasPageTitle || copy.eyebrow || copy.description) && (
            <div>
              {copy.eyebrow && <p>{copy.eyebrow}</p>}
              {!hasPageTitle && <h2 id="komei-categories-title">{copy.title}</h2>}
              {copy.description && <span>{copy.description}</span>}
            </div>
          )}
          <div class="komei-section-heading__meta" aria-label="专题摘要">
            <span>{categories.length} 组</span>
          </div>
        </div>
        {categories.length > 0 ? (
          <div class="komei-category-overview__grid">
            {categories.map((category, index) => {
              const showChildren = variant === "directory" && category.subfolders.length > 0
              const description =
                category.description || (showChildren ? "" : category.sample.join(" · "))
              const entry = (
                <a
                  class="komei-category-card"
                  href={resolveRelative(fileData.slug!, category.href)}
                  style={{ "--komei-category-accent": category.accent }}
                >
                  <span class="komei-category-card__index" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <Title class="komei-category-card__name">{category.title}</Title>
                  {description && (
                    <span class="komei-category-card__description">{description}</span>
                  )}
                  <span class="komei-category-card__footer">
                    <span class="komei-category-card__count">
                      {category.family && "笔记家族 · "}
                      {category.count} 篇
                      {showChildren && ` · ${category.subfolders.length} 个子目录`}
                    </span>
                    <span class="komei-category-card__open" aria-hidden="true">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.75"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path d="M5 12h14" />
                        <path d="m14 7 5 5-5 5" />
                      </svg>
                    </span>
                  </span>
                </a>
              )

              if (variant === "cards") return entry

              return (
                <div class="komei-category-entry">
                  {entry}
                  {showChildren && (
                    <ul class="komei-category-children" aria-label={`${category.title}的子目录`}>
                      {category.subfolders.map((child) => (
                        <li>
                          <a
                            class="komei-category-child internal"
                            href={resolveRelative(fileData.slug!, child.href)}
                            data-no-popover="true"
                          >
                            <span>{child.title}</span>
                            <small>
                              {child.family && "笔记家族 · "}
                              {child.count} 篇
                            </small>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <p class="komei-empty-state">{komeijireimuConfig.homepage.sections.categories.empty}</p>
        )}
      </section>
    )
  }

  return CategoryOverview
}) satisfies QuartzComponentConstructor<Options | undefined>
