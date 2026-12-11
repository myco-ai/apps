import { appFragment, publicAppLink, readAppRoute } from "../_lib/page-route";

export type ReadingRoute = { article: string; highlight?: string };
type Row = { id: string; data: Record<string, unknown> };
const validID = (value: string) => /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value);

/** A route selects existing page data; it never creates or processes an entry. */
export function readingRoute(fragment: string): ReadingRoute | null {
  const route = readAppRoute(fragment);
  if (!route) return null;
  if (route.name !== "article" || route.params.getAll("id").length !== 1 ||
    route.params.getAll("highlight").length > 1 ||
    [...route.params.keys()].some(key => key !== "id" && key !== "highlight")) throw Error("invalid_reading_route");
  const article = route.params.get("id") || "";
  const highlight = route.params.get("highlight");
  if (!validID(article) || (highlight !== null && !validID(highlight))) throw Error("invalid_reading_route");
  return { article, ...(highlight ? { highlight } : {}) };
}

export function readingFragment(article: string, highlight?: string): string {
  if (!validID(article) || (highlight !== undefined && !validID(highlight))) throw Error("invalid_reading_route");
  return appFragment("article", { id: article, highlight });
}

export function resolveReadingRoute(route: ReadingRoute, articles: Row[], highlights: Row[]): ReadingRoute {
  if (!articles.some(row => row.id === route.article)) throw Error("article_not_found");
  if (route.highlight && !highlights.some(row => row.id === route.highlight && row.data.article === route.article)) throw Error("highlight_not_found");
  return route;
}

export const readingLink = (pageURL: string, article: string, highlight?: string) => publicAppLink(pageURL, readingFragment(article, highlight));
