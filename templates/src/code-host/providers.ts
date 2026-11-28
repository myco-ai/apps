// All provider endpoints, domain normalization and query rules belong to this app.
// The host only supplies opaque credentials and a constrained HTTP transport.
import {
  myco,
  type CredentialConnection,
  type CredentialDescriptor,
} from "../_lib/myco";
import type {
  Account,
  Provider,
  Query,
  Item,
  Repository,
  Commit,
  Branch,
} from "./client";
import { validRepository } from "./filters";

type Row = Record<string, any>;
type HTTPResult = {
  status: number;
  headers: Record<string, string>;
  body: string;
  encoding: string;
  truncated?: boolean;
};
export type Transport = (
  account: Account,
  path: string,
  query?: Record<string, string>,
) => Promise<{ data: any; more: boolean }>;
const failure = (code: string, message: string): never => {
  throw Object.assign(new Error(message), { code });
};
const normalizeHost = (value: string) => {
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return failure("invalid_argument", "Enter an HTTPS server origin");
  }
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    (u.pathname !== "/" && u.pathname !== "")
  )
    return failure("invalid_argument", "Enter an HTTPS origin without a path");
  return u.origin;
};
export function destination(provider: Provider, host: string) {
  host = normalizeHost(host);
  return provider === "github"
    ? {
        origin: host === "https://github.com" ? "https://api.github.com" : host,
        base: host === "https://github.com" ? "" : "/api/v3",
      }
    : { origin: host, base: provider === "gitlab" ? "/api/v4" : "/api/v1" };
}
export function descriptor(
  provider: Provider,
  host: string,
  name: string,
): CredentialDescriptor {
  const { origin, base } = destination(provider, host);
  const rules =
    provider === "gitlab"
      ? ["/user", "/projects/", "/projects", "/issues", "/merge_requests"]
      : ["/user", "/user/repos", "/repos/", "/search/"];
  return {
    name: name || host,
    origin,
    authentication: provider === "gitea" ? "token" : "bearer",
    paths: rules.map((p) => ({
      path: base + p,
      ...(p.endsWith("/") ? { prefix: true } : {}),
    })),
  };
}
// Queue locally instead of relying on retries when a details view requests several reads.
const requestSlots = new Map<
  string,
  { active: number; waiting: (() => void)[] }
>();
async function withRequestSlot<T>(
  id: string,
  run: () => Promise<T>,
): Promise<T> {
  let slot = requestSlots.get(id);
  if (!slot) {
    slot = { active: 0, waiting: [] };
    requestSlots.set(id, slot);
  }
  if (slot.active >= 2)
    await new Promise<void>((resolve) => slot!.waiting.push(resolve));
  else slot.active++;
  try {
    return await run();
  } finally {
    const next = slot.waiting.shift();
    if (next) next();
    else {
      slot.active--;
      if (slot.active === 0) requestSlots.delete(id);
    }
  }
}
const defaultTransport: Transport = (account, path, query = {}) =>
  withRequestSlot(account.id, async () => {
    if (!myco?.os) return failure("unsupported", "Update the desktop myco App");
    const res = (await myco.os.net.fetch({
      credential: account.id,
      path: destination(account.provider, account.host).base + path,
      query,
      method: "GET",
      response: "text",
      max_bytes: 4 << 20,
      timeout_ms: 20000,
      headers: {},
    })) as HTTPResult;
    if (res.status === 401)
      return failure("no_credentials", "Reconnect this account");
    if (
      res.status === 429 ||
      (res.status === 403 && res.headers["x-ratelimit-remaining"] === "0")
    )
      return failure("rate_limited", "Wait before refreshing");
    if (res.status === 403)
      return failure(
        "permission_denied",
        "Check repository access and SSO permissions",
      );
    if (res.status === 404)
      return failure("not_found", "Resource is missing or inaccessible");
    if (res.status < 200 || res.status >= 300)
      return failure("provider_error", `Provider returned HTTP ${res.status}`);
    if (res.encoding !== "utf8" || res.truncated)
      return failure("invalid_response", "Unexpected provider response");
    let data: any;
    try {
      data = JSON.parse(res.body);
    } catch {
      return failure("invalid_response", "Expected JSON response");
    }
    return {
      data,
      more:
        !!res.headers["x-next-page"] ||
        /rel="next"/.test(res.headers.link || ""),
    };
  });
let accountCache: Account[] = [];
const metadataKey = (id: string) => "code-host-connection-v2:" + id;
const requireBridge = () => {
  if (!myco?.credentials || !myco.storage || !myco.os)
    return failure(
      "unsupported",
      "Update the desktop myco App and this application",
    );
  return myco;
};
// Recover only new generic connections when a host reply or local metadata write
// was interrupted. Legacy forge credentials are never read or migrated.
function restoredAccount(c: CredentialConnection): Account | null {
  const paths = new Set(c.paths.map((p) => p.path));
  const provider: Provider | null = paths.has("/api/v4/user")
    ? "gitlab"
    : paths.has("/api/v1/user")
      ? "gitea"
      : paths.has("/api/v3/user") ||
          (c.origin === "https://api.github.com" && paths.has("/user"))
        ? "github"
        : null;
  if (!provider) return null;
  const host =
    provider === "github" && c.origin === "https://api.github.com"
      ? "https://github.com"
      : c.origin;
  return {
    id: c.id,
    provider,
    host,
    login: "",
    name: c.name,
    source: c.source === "token" ? "token" : "cli",
  };
}
export async function accounts(
  action: string,
  input: Record<string, unknown> = {},
): Promise<
  Account[] | Account | boolean | { cli: string; installed: boolean }[]
> {
  const bridge = requireBridge();
  if (action === "discover") return []; // Identity discovery and selection now happen exclusively in the host dialog.
  if (action === "list") {
    const connections = await bridge.credentials!.list();
    const saved = await Promise.all(
      connections.map(async (c) => {
        const existing = await bridge.storage!.get<Account>(metadataKey(c.id));
        if (
          existing &&
          existing.id === c.id &&
          c.origin === destination(existing.provider, existing.host).origin
        )
          return existing;
        const recovered = restoredAccount(c);
        if (recovered) await bridge.storage!.set(metadataKey(c.id), recovered);
        return recovered;
      }),
    );
    accountCache = saved.filter((a): a is Account => !!a);
    return accountCache;
  }
  if (action === "remove") {
    const id = String(input.id || "");
    await bridge.credentials!.remove(id);
    accountCache = accountCache.filter((a) => a.id !== id);
    await bridge.storage!.remove(metadataKey(id));
    return true;
  }
  if (action !== "connect")
    return failure("invalid_argument", "Unknown connection action");
  const provider = String(input.provider || "") as Provider;
  if (!["github", "gitlab", "gitea"].includes(provider))
    return failure("invalid_argument", "Choose a provider");
  const host = normalizeHost(String(input.host || ""));
  const connection: CredentialConnection = await bridge.credentials!.connect(
    descriptor(provider, host, String(input.name || "")),
  );
  const a: Account = {
    id: connection.id,
    provider,
    host,
    login: "",
    name: String(input.name || host),
    source: connection.source === "token" ? "token" : "cli",
  };
  accountCache = [...accountCache, a];
  // Store each connection separately: concurrent connects/removes must not rewrite a stale list.
  await bridge.storage!.set(metadataKey(a.id), a);
  // A failed identity read preserves the authorized connection. The user can retry or remove it.
  const { data } = await defaultTransport(a, "/user");
  a.login = String(data.login || data.username || "");
  if (!/^[a-zA-Z0-9_.@-]{1,200}$/.test(a.login))
    return failure(
      "invalid_response",
      "The server did not return an account identity",
    );
  if (!input.name) a.name = a.login;
  await bridge.storage!.set(metadataKey(a.id), a);
  return a;
}
export const filterSupport = {
  version: 1,
  providers: {
    github: ["author", "label", "updated_after", "draft", "sort", "merged"],
    gitlab: ["author", "label", "updated_after", "draft", "sort", "merged"],
    gitea: ["author_repo", "updated_after"],
  },
};

const pageArgs = (q: Query) => ({ page: String(q.page || 1), per_page: "50" });
const rows = (value: any): Row[] => {
  if (!Array.isArray(value))
    return failure("invalid_response", "Expected a list");
  return value;
};
const paged = (items: any[], more: boolean, q: Query, incomplete = false) => ({
  items,
  has_more: more,
  page: q.page || 1,
  incomplete,
});
const projects = new Map<string, string>();
function rememberProjects(a: Account, data: Row[]) {
  for (const r of data) {
    if (/^\d+$/.test(String(r.id)) && typeof r.path_with_namespace === "string")
      projects.set(a.id + ":" + r.path_with_namespace, String(r.id));
  }
}
async function projectID(
  a: Account,
  repo: string,
  get: Transport,
): Promise<string> {
  const key = a.id + ":" + repo;
  const saved = projects.get(key);
  if (saved) return saved;
  for (let page = 1; page <= 10; page++) {
    const res = await get(a, "/projects", {
      search: repo.split("/").slice(-1)[0],
      per_page: "100",
      page: String(page),
      simple: "true",
    });
    rememberProjects(a, rows(res.data));
    const id = projects.get(key);
    if (id) return id;
    if (!res.more) break;
  }
  return failure(
    "not_found",
    "Select an accessible repository from the repository list",
  );
}
function validate(a: Account, q: Query) {
  if (!Number.isInteger(q.page) || q.page! < 1 || q.page! > 100)
    return failure("invalid_argument", "Page must be between 1 and 100");
  if (
    !["pull", "issue"].includes(q.kind!) ||
    !["open", "closed", "all", "merged"].includes(q.state!) ||
    !["created", "assigned", "review", "repo"].includes(q.scope!)
  )
    return failure("invalid_argument", "Invalid query scope or state");
  if (q.repo && !validRepository(a.provider, q.repo))
    return failure("invalid_argument", "Invalid repository path");
  if ((q.search || "").length > 200)
    return failure("invalid_argument", "Search is too long");
  const f = q.filters || {};
  if (q.state === "merged" && (q.kind !== "pull" || a.provider === "gitea"))
    return failure("filter_unavailable", "Merged state is unavailable");
  if (f.author && !/^[a-zA-Z0-9_.\[\]-]{1,100}$/.test(f.author))
    return failure("invalid_argument", "Enter a username");
  if (
    f.author &&
    q.scope === "created" &&
    f.author.toLowerCase() !== a.login.toLowerCase()
  )
    return failure(
      "invalid_argument",
      "Author conflicts with created-by-me scope",
    );
  if (
    f.label &&
    (f.label.length > 100 ||
      /[,\x00-\x1f\x7f]/.test(f.label) ||
      f.label.trim() !== f.label)
  )
    return failure("invalid_argument", "Enter one label");
  if (a.provider === "gitlab" && /^(Any|None)$/i.test(f.label || ""))
    return failure("filter_unavailable", "Reserved GitLab label");
  if (
    f.updated_after &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(f.updated_after) ||
      !Number.isFinite(Date.parse(f.updated_after)) ||
      new Date(f.updated_after).toISOString().slice(0, 10) !== f.updated_after)
  )
    return failure("invalid_argument", "Enter a UTC date");
  if (f.draft && (q.kind !== "pull" || !["only", "exclude"].includes(f.draft)))
    return failure("invalid_argument", "Invalid draft filter");
  if (
    f.sort &&
    !["updated_desc", "updated_asc", "created_desc", "created_asc"].includes(
      f.sort,
    )
  )
    return failure("invalid_argument", "Invalid sort");
  if (
    a.provider === "gitea" &&
    (f.label || f.draft || f.sort || (f.author && !q.repo))
  )
    return failure(
      "filter_unavailable",
      "This Gitea filter combination is unavailable",
    );
}
export function normalize(a: Account, r: Row, q: Query): Item {
  let repo = q.repo || r.repository?.full_name || "";
  if (!repo && r.repository_url) {
    const prefix = destination(a.provider, a.host);
    const path = String(r.repository_url).replace(
      prefix.origin + prefix.base + "/repos/",
      "",
    );
    if (validRepository(a.provider, path)) repo = path;
  }
  if (a.provider === "gitlab" && !repo) {
    try {
      repo = new URL(r.web_url).pathname.slice(1).split("/-/")[0];
    } catch {}
  }
  const lab = a.provider === "gitlab";
  let state = r.state === "opened" ? "open" : String(r.state || "");
  if (r.merged_at || r.merged || r.pull_request?.merged_at) state = "merged";
  return {
    account: a.id,
    number: Number(lab ? r.iid : r.number),
    repo,
    project: lab ? String(r.project_id || "") : "",
    kind: q.kind || "pull",
    title: String(r.title || ""),
    body: String(lab ? r.description || "" : r.body || ""),
    url: String(lab ? r.web_url || "" : r.html_url || ""),
    state,
    author: String(lab ? r.author?.username || "" : r.user?.login || ""),
    updated: String(r.updated_at || ""),
    created: String(r.created_at || ""),
    comments: Number(lab ? r.user_notes_count || 0 : r.comments || 0),
    draft: !!r.draft,
    labels: (r.labels || []).map((l: any) =>
      typeof l === "string" ? l : String(l.name || ""),
    ),
    branch: String(lab ? r.source_branch || "" : r.head?.ref || ""),
    base: String(lab ? r.target_branch || "" : r.base?.ref || ""),
  };
}
export async function providerQuery(
  a: Account,
  input: Query,
  get: Transport = defaultTransport,
): Promise<any> {
  const q: Query = {
    ...input,
    page: input.page || 1,
    kind: input.kind || "pull",
    state: input.state || "open",
    scope: input.scope || "created",
  };
  validate(a, q);
  const params: Record<string, string> = pageArgs(q),
    lab = a.provider === "gitlab",
    gh = a.provider === "github";
  const f = q.filters || {},
    [sort, order] = (f.sort || "updated_desc").split("_");
  if (q.action === "repos") {
    if (lab) {
      Object.assign(params, {
        membership: "true",
        order_by: "last_activity_at",
      });
      if (q.search) params.search = q.search;
    } else params.sort = "updated";
    const r = await get(a, lab ? "/projects" : "/user/repos", params),
      data = rows(r.data);
    if (lab) rememberProjects(a, data);
    const items: Repository[] = data.map((v) => ({
      id: String(v.id),
      name: String(lab ? v.path_with_namespace : v.full_name),
      url: String(lab ? v.web_url : v.html_url),
      private: lab ? v.visibility !== "public" : !!v.private,
    }));
    return paged(items, r.more, q);
  }
  let repoBase = q.repo
    ? lab
      ? "/projects/" + (await projectID(a, q.repo, get))
      : "/repos/" + q.repo.split("/").map(encodeURIComponent).join("/")
    : "";
  if (q.action === "branches" || q.action === "commits")
    return history(a, q, repoBase, get);
  if (q.action === "list") {
    if (q.scope === "repo" && !q.repo)
      return failure("invalid_argument", "Select a repository");
    if (q.kind === "issue" && q.scope === "review")
      return failure("invalid_argument", "Review scope requires pull requests");
    let path = "";
    if (gh) {
      const terms = [q.kind === "pull" ? "is:pr" : "is:issue"];
      if (q.state !== "all") terms.push("is:" + q.state);
      if (q.scope !== "repo")
        terms.push(
          (
            {
              created: "author:",
              assigned: "assignee:",
              review: "review-requested:",
            } as Record<string, string>
          )[q.scope!] + a.login,
        );
      if (q.repo) terms.push("repo:" + q.repo);
      if (q.search) terms.push(JSON.stringify(q.search));
      if (f.author && q.scope !== "created") terms.push("author:" + f.author);
      if (f.label) terms.push("label:" + JSON.stringify(f.label));
      if (f.updated_after) terms.push("updated:>=" + f.updated_after);
      if (f.draft) terms.push("draft:" + String(f.draft === "only"));
      Object.assign(params, { q: terms.join(" "), sort, order });
      const r = await get(a, "/search/issues", params);
      return paged(
        rows(r.data.items).map((v) => normalize(a, v, q)),
        r.more,
        q,
        !!r.data.incomplete_results,
      );
    }
    if (lab) {
      path = repoBase + (q.kind === "pull" ? "/merge_requests" : "/issues");
      Object.assign(params, {
        state: q.state === "open" ? "opened" : q.state!,
        order_by: sort + "_at",
        sort: order,
        scope: (
          {
            created: "created_by_me",
            assigned: "assigned_to_me",
            review: "all",
            repo: "all",
          } as Record<string, string>
        )[q.scope!],
      });
      if (q.scope === "review") params.reviewer_username = a.login;
      if (q.search) params.search = q.search;
      if (f.author) params.author_username = f.author;
      if (f.label) params.labels = f.label;
      if (f.updated_after)
        params.updated_after = f.updated_after + "T00:00:00Z";
      if (f.draft) params.wip = f.draft === "only" ? "yes" : "no";
    } else {
      path = repoBase ? repoBase + "/issues" : "/repos/issues/search";
      Object.assign(params, {
        type: q.kind === "pull" ? "pulls" : "issues",
        state: q.state!,
        sort: "updated",
        limit: "50",
      });
      if (repoBase) {
        if (q.scope === "review")
          return failure("scope_unavailable", "Clear the repository filter");
        if (q.scope === "created") params.created_by = a.login;
        if (q.scope === "assigned") params.assigned_by = a.login;
      } else if (q.scope !== "repo")
        params[
          (
            {
              created: "created",
              assigned: "assigned",
              review: "review_requested",
            } as Record<string, string>
          )[q.scope!]
        ] = "true";
      if (q.search) params.q = q.search;
      if (f.author) params.created_by = f.author;
      if (f.updated_after) params.since = f.updated_after + "T00:00:00Z";
    }
    const r = await get(a, path, params);
    return paged(
      rows(r.data).map((v) => normalize(a, v, q)),
      r.more,
      q,
    );
  }
  if (
    !repoBase ||
    !Number.isInteger(q.number) ||
    q.number! < 1 ||
    q.number! > 100000000
  )
    return failure("invalid_argument", "Select a repository and item");
  let path =
    repoBase +
    (q.kind === "pull" ? (lab ? "/merge_requests/" : "/pulls/") : "/issues/") +
    q.number;
  if (q.action === "detail") {
    const r = await get(a, path);
    return normalize(a, r.data, q);
  }
  if (q.action === "comments") {
    if (lab) {
      path += "/notes";
      Object.assign(params, { sort: "asc", order_by: "created_at" });
    } else path = repoBase + "/issues/" + q.number + "/comments";
    const r = await get(a, path, params);
    return paged(
      rows(r.data)
        .filter((v) => !v.system)
        .map((v) => ({
          author: String(
            lab
              ? v.author?.username || ""
              : v.user?.login || v.user?.username || "",
          ),
          body: String(v.body || ""),
          at: String(v.created_at || ""),
          url: String(v.html_url || ""),
        })),
      r.more,
      q,
    );
  }
  if (q.action !== "files" || q.kind !== "pull")
    return failure("invalid_argument", "Unsupported action");
  path += lab ? "/diffs" : "/files";
  const r = await get(a, path, params);
  return paged(
    rows(r.data).map((v) => ({
      name: String(lab ? v.new_path : v.filename),
      patch: String(lab ? v.diff || "" : v.patch || ""),
      status: lab
        ? v.deleted_file
          ? "removed"
          : v.new_file
            ? "added"
            : "modified"
        : String(v.status || ""),
    })),
    r.more,
    q,
  );
}
const shaPattern = /^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/;
async function history(a: Account, q: Query, base: string, get: Transport) {
  if (!base) return failure("invalid_argument", "Select a repository");
  const ref = q.ref || "";
  if (
    ref.length > 255 ||
    /[\s\x00-\x1f\x7f~^:?*\[\\]/.test(ref) ||
    ref.includes("..") ||
    ref.includes("@{") ||
    ref.startsWith("-")
  )
    return failure("invalid_argument", "Enter a branch name or commit SHA");
  const lab = a.provider === "gitlab",
    params: Record<string, string> = pageArgs(q);
  if (a.provider === "gitea") params.limit = "50";
  if (q.action === "commits" && ref) params[lab ? "ref_name" : "sha"] = ref;
  if (q.action === "commits" && lab) params.order = "topo";
  const r = await get(
      a,
      base + (lab ? "/repository" : "") + "/" + q.action,
      params,
    ),
    data = rows(r.data);
  if (data.length > 50)
    return failure("too_large", "History page exceeds 50 entries");
  if (q.action === "branches")
    return paged(
      data.map((v) => {
        const sha = String(
          a.provider === "github" ? v.commit?.sha : v.commit?.id,
        );
        if (!shaPattern.test(sha))
          return failure("invalid_response", "Invalid branch head");
        return { name: String(v.name), sha } as Branch;
      }),
      r.more,
      q,
    );
  const commits: Commit[] = data.map((v) => {
    const message = String(lab ? v.message || "" : v.commit?.message || ""),
      sha = String(lab ? v.id : v.sha),
      parents: string[] = lab
        ? v.parent_ids || []
        : (v.parents || []).map((p: Row) => p.sha);
    if (
      !shaPattern.test(sha) ||
      parents.length > 64 ||
      parents.some((p) => !shaPattern.test(p))
    )
      return failure("invalid_response", "Invalid commit identity");
    return {
      sha,
      parents,
      message,
      subject: message.split("\n")[0],
      author: String(lab ? v.author_name || "" : v.commit?.author?.name || ""),
      date: String(
        lab ? v.committed_date || "" : v.commit?.committer?.date || "",
      ),
      url: String(lab ? v.web_url || "" : v.html_url || ""),
    };
  });
  return paged(commits, r.more, q);
}
export async function query<T>(input: Query): Promise<T> {
  const a = accountCache.find((v) => v.id === input.account);
  if (!a) return failure("no_credentials", "Reconnect this account");
  if (!a.login) {
    const { data } = await defaultTransport(a, "/user");
    a.login = String(data.login || data.username || "");
    if (!/^[a-zA-Z0-9_.@-]{1,200}$/.test(a.login))
      return failure("invalid_response", "Invalid account identity");
    if (a.name === a.host) a.name = a.login;
    await requireBridge().storage!.set(metadataKey(a.id), a);
  }
  return providerQuery(a, input) as Promise<T>;
}
