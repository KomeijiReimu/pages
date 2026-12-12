import { changelogDays } from "../../util/changelog"
import {
  renderChangelogSubscribePage,
  subscribePageSlug,
} from "../../components/ChangelogSubscribePage"
import { changelogSubscriptionUrls } from "../../components/ChangelogSubscription"
import type { BuildCtx } from "../../util/ctx"
import { escapeHTML } from "../../util/escape"
import { type FullSlug, slugifyFilePath } from "../../util/path"
import type { QuartzEmitterPlugin } from "../types"
import type { ProcessedContent } from "../vfile"
import { write } from "./helpers"

const changelog = "changelog/index"

async function emitFeed(ctx: BuildCtx, content: ProcessedContent[]) {
  const { baseUrl, pageTitle } = ctx.cfg.configuration
  if (!baseUrl) throw new Error("ChangelogFeed requires configuration.baseUrl")
  const page = new URL("changelog/", `https://${baseUrl.replace(/\/$/, "")}/`).href
  const tree = content.find(([, file]) => file.data.slug === changelog)?.[0]
  const items = changelogDays(tree)
    .map(({ key, date, anchor, body }) => {
      // RSS descriptions contain HTML inside XML: escape the author's text at both boundaries.
      const description = escapeHTML(body.join("\n")).replace(/\n+/g, "<br>")
      return `<item>
  <title>${key} 更新日志</title>
  <link>${escapeHTML(page + "#" + encodeURIComponent(anchor))}</link>
  <guid isPermaLink="false">changelog:${key}</guid>
  <pubDate>${date.toUTCString()}</pubDate>
  <description>${escapeHTML(description)}</description>
</item>`
    })
    .join("\n")

  return [
    await write({
      ctx,
      slug: "changelog/feed" as FullSlug,
      ext: ".xml",
      content: `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${escapeHTML(pageTitle)} · 更新日志</title>
<link>${escapeHTML(page)}</link>
<description>按日期发布的更新日志</description>
${items}
</channel></rss>\n`,
    }),
  ]
}

export const ChangelogFeed: QuartzEmitterPlugin = () => ({
  name: "ChangelogFeed",
  async emit(ctx, content) {
    const { baseUrl, pageTitle } = ctx.cfg.configuration
    const { feedUrl } = changelogSubscriptionUrls(baseUrl, subscribePageSlug)
    const channel = escapeHTML(`${pageTitle} · 更新日志`)
    return [
      ...(await emitFeed(ctx, content)),
      await write({
        ctx,
        slug: subscribePageSlug,
        ext: ".html",
        content: renderChangelogSubscribePage(feedUrl, pageTitle),
      }),
      await write({
        ctx,
        slug: "changelog/subscribe/changelog" as FullSlug,
        ext: ".opml",
        content: `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>${channel}</title></head>
  <body><outline type="rss" text="${channel}" title="${channel}" xmlUrl="${escapeHTML(feedUrl)}"/></body>
</opml>\n`,
      }),
    ]
  },
  partialEmit(ctx, content, _resources, changes) {
    return changes.some(({ path }) => path.endsWith(".md") && slugifyFilePath(path) === changelog)
      ? emitFeed(ctx, content)
      : null
  },
})
