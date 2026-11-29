type IssueIdentity = { id: string; data: { n?: number } };
const validID = (id: string) => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id);

/** Stable record IDs are canonical; the team's displayed key is an alias. */
export function issueFragment(id: string): string {
  if (!validID(id)) throw Error("invalid_issue_id");
  return `#${id}`;
}

export function resolveIssueRoute(fragment: string, rows: IssueIdentity[], prefix: string): string | null {
  if (!fragment || fragment === "#") return null;
  if (!fragment.startsWith("#") || fragment.length > 512) throw Error("issue_not_found");
  const value = decodeURIComponent(fragment.slice(1));
  if (!validID(value)) throw Error("issue_not_found");
  const exact = rows.find(r => r.id === value);
  if (exact) return exact.id;
  const key = `${prefix.toUpperCase()}-`;
  const number = value.toUpperCase().startsWith(key) ? value.slice(key.length) : "";
  if (!/^[1-9][0-9]*$/.test(number) || !Number.isSafeInteger(Number(number))) throw Error("issue_not_found");
  const matches = rows.filter(r => Number(r.data.n) === Number(number));
  const canonical = matches.find(r => r.id === `i${number}`);
  if (canonical) return canonical.id;
  if (matches.length === 1) return matches[0].id;
  throw Error("issue_not_found");
}

/** Never share the desktop's private iframe URL or its presentation query. */
export function issueLink(pageURL: string, id: string): string {
  const u = new URL(pageURL);
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || u.search ||
      !/\/pages\/pg_[a-z0-9]+\/?$/i.test(u.pathname)) throw Error("invalid_page_url");
  u.hash = issueFragment(id);
  return u.href;
}
