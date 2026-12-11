import { myco } from "../_lib/myco";
import { t as uiText } from "../_lib/i18n";
import { articles, highlights, kit } from "./model";
import { readingLink, resolveReadingRoute } from "./route";
import { copy } from "./ui";

/** Share the canonical page, never the desktop's private iframe address. */
export async function copyReadingLink(article: string, highlight?: string) {
  try {
    resolveReadingRoute({ article, highlight }, articles.rows, highlights.rows);
    const ctx = await myco!.ready;
    if (!ctx.page.url) throw Error("missing_page_url");
    const url = readingLink(ctx.page.url, article, highlight);
    kit.flash(await copy(url) ? uiText("链接已复制") : uiText("复制不了"));
  } catch (error) {
    const message = (error as Error).message;
    kit.flash(message === "article_not_found" ? uiText("这篇已经删除了") : message === "highlight_not_found" ? uiText("找不到这条划线") : uiText("此客户端暂不支持复制直达链接，请更新 App"));
  }
}
