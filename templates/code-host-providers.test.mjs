import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
const manifest = JSON.parse(
  readFileSync(new URL("src/code-host/public/myco.json", import.meta.url)),
);
assert.ok(manifest.os.includes("network"));
assert.ok(
  !manifest.net?.length,
  "owner-configured private servers need individual host consent, not a fixed public-host list",
);
globalThis.window = {};
const bundled = await build({
  entryPoints: [
    new URL("src/code-host/providers.ts", import.meta.url).pathname,
  ],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const { providerQuery, descriptor } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundled.outputFiles[0].text).toString("base64")
);
const account = (provider) => ({
  id: "fixture-" + provider,
  provider,
  host: "https://" + (provider === "github" ? "github.com" : "git.example.com"),
  login: "demo",
  name: "Fixture",
  source: "token",
});
for (const provider of ["github", "gitlab", "gitea"]) {
  const a = account(provider),
    calls = [];
  const sha = "a".repeat(40),
    parent = "b".repeat(40);
  const get = async (a, path, q = {}) => {
    calls.push({ path, q });
    if (path === "/projects")
      return {
        data: [
          {
            id: 42,
            path_with_namespace: "acme/widget",
            web_url: "https://git.example.com/acme/widget",
            visibility: "private",
          },
        ],
        more: false,
      };
    if (path === "/user/repos")
      return {
        data: [
          {
            id: 42,
            full_name: "acme/widget",
            html_url: a.host + "/acme/widget",
            private: true,
          },
        ],
        more: true,
      };
    if (path.endsWith("/branches"))
      return {
        data: [
          {
            name: "main",
            commit: provider === "github" ? { sha } : { id: sha },
          },
        ],
        more: false,
      };
    if (path.endsWith("/commits"))
      return {
        data:
          provider === "gitlab"
            ? [
                {
                  id: sha,
                  message: "Subject\nBody",
                  author_name: "Demo",
                  committed_date: "2026-11-28",
                  parent_ids: [parent],
                },
              ]
            : [
                {
                  sha,
                  commit: {
                    message: "Subject\nBody",
                    author: { name: "Demo" },
                    committer: { date: "2026-11-28" },
                  },
                  parents: [{ sha: parent }],
                },
              ],
        more: false,
      };
    if (path.endsWith("/comments") || path.endsWith("/notes"))
      return {
        data: [
          {
            body: "Comment",
            user: { login: "reviewer" },
            author: { username: "reviewer" },
            created_at: "2026-11-28",
          },
        ],
        more: false,
      };
    if (path.endsWith("/files") || path.endsWith("/diffs"))
      return {
        data: [
          {
            filename: "main.ts",
            new_path: "main.ts",
            status: "modified",
            patch: "+new",
            diff: "+new",
          },
        ],
        more: false,
      };
    const item =
      provider === "gitlab"
        ? {
            iid: 7,
            project_id: 42,
            title: "Fixture",
            description: "Body",
            web_url: a.host + "/acme/widget/-/merge_requests/7",
            author: { username: "demo" },
            state: "opened",
            labels: ["bug"],
          }
        : {
            number: 7,
            title: "Fixture",
            body: "Body",
            html_url: a.host + "/acme/widget/pull/7",
            user: { login: "demo" },
            repository: { full_name: "acme/widget" },
            state: "open",
            labels: [{ name: "bug" }],
          };
    if (path === "/search/issues")
      return { data: { items: [item] }, more: true };
    if (/\/(pulls|issues|merge_requests)\/7$/.test(path))
      return { data: item, more: false };
    return { data: [item], more: true };
  };
  const repos = await providerQuery(
    a,
    { account: a.id, action: "repos", page: 1 },
    get,
  );
  assert.equal(repos.items[0].name, "acme/widget");
  assert.equal(repos.items[0].private, true);
  const filters =
    provider === "gitea"
      ? { author: "demo", updated_after: "2026-11-01" }
      : {
          author: "reviewer",
          label: "needs review",
          draft: "exclude",
          updated_after: "2026-11-01",
          sort: "created_asc",
        };
  const listed = await providerQuery(
    a,
    {
      account: a.id,
      action: "list",
      repo: "acme/widget",
      scope: "repo",
      filters,
    },
    get,
  );
  assert.equal(listed.items[0].title, "Fixture");
  assert.equal(listed.items[0].repo, "acme/widget");
  assert.deepEqual(listed.items[0].labels, ["bug"]);
  assert.equal(listed.has_more, true);
  const request = calls.at(-1);
  if (provider === "github") {
    assert.match(request.q.q, /label:"needs review"/);
    assert.match(request.q.q, /draft:false/);
    assert.equal(request.q.sort, "created");
  }
  if (provider === "gitlab") {
    assert.equal(request.path, "/projects/42/merge_requests");
    assert.equal(request.q.author_username, "reviewer");
    assert.equal(request.q.wip, "no");
  }
  if (provider === "gitea") assert.equal(request.q.created_by, "demo");
  for (const action of ["detail", "comments", "files"]) {
    const result = await providerQuery(
      a,
      { account: a.id, action, repo: "acme/widget", number: 7 },
      get,
    );
    assert.ok(
      action === "detail" ? result.body === "Body" : result.items.length === 1,
    );
  }
  const branches = await providerQuery(
    a,
    { account: a.id, action: "branches", repo: "acme/widget" },
    get,
  );
  assert.equal(branches.items[0].sha, sha);
  const commits = await providerQuery(
    a,
    {
      account: a.id,
      action: "commits",
      repo: "acme/widget",
      ref: "feature/demo",
    },
    get,
  );
  assert.equal(commits.items[0].subject, "Subject");
  assert.deepEqual(commits.items[0].parents, [parent]);
  assert.equal(
    calls.at(-1).q[provider === "gitlab" ? "ref_name" : "sha"],
    "feature/demo",
  );
  for (const ref of ["../main", "-option", "main?secret=x", "a\\b"])
    await assert.rejects(
      () =>
        providerQuery(
          a,
          { account: a.id, action: "commits", repo: "acme/widget", ref },
          get,
        ),
      (e) => e.code === "invalid_argument",
    );
  for (const repo of ["../repo", "acme/..", "acme/%2fsecret"])
    await assert.rejects(
      () => providerQuery(a, { account: a.id, action: "list", repo }, get),
      (e) => e.code === "invalid_argument",
    );
  const d = descriptor(provider, a.host, "Fixture");
  assert.ok(d.paths.length > 0);
  assert.equal(d.authentication, provider === "gitea" ? "token" : "bearer");
  assert.ok(
    calls.every((c) => !c.path.includes("%2F")),
    "GitLab uses numeric ids rather than encoded namespace separators",
  );
}
await assert.rejects(
  () =>
    providerQuery(
      account("github"),
      {
        account: "a",
        action: "list",
        filters: { updated_after: "2026-02-30" },
      },
      async () => {
        throw Error("must not send invalid filter");
      },
    ),
  (e) => e.code === "invalid_argument",
);
console.log(
  "PASS three-provider app-owned reads, pagination, filters, details, diffs, history and path validation",
);

// The shared host storage must receive per-connection writes, not stale full lists.
const connectionRows = new Map(),
  storage = new Map(),
  storageWrites = [];
let next = 0;
globalThis.window.myco = {
  credentials: {
    list: async () => [...connectionRows.values()],
    connect: async (d) => {
      const c = { ...d, id: "fixture-" + ++next, source: "token" };
      connectionRows.set(c.id, c);
      return c;
    },
    remove: async (id) => {
      connectionRows.delete(id);
      return true;
    },
  },
  storage: {
    get: async (key) => storage.get(key) || null,
    set: async (key, value) => {
      storageWrites.push({ key, value });
      storage.set(key, structuredClone(value));
    },
    remove: async (key) => storage.delete(key),
  },
  os: {
    net: {
      fetch: async () => ({
        status: 200,
        encoding: "utf8",
        headers: {},
        body: JSON.stringify({ login: "demo" }),
      }),
    },
  },
};
const connected = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      bundled.outputFiles[0].text + "\n// account lifecycle fixture",
    ).toString("base64")
);
const created = await Promise.all(
  ["One", "Two"].map((name) =>
    connected.accounts("connect", {
      provider: "github",
      host: "https://github.com",
      name,
    }),
  ),
);
assert.equal((await connected.accounts("list")).length, 2);
assert.ok(
  storageWrites.every(
    (w) => !Array.isArray(w.value) && w.key.endsWith(":" + w.value.id),
  ),
);
// A timed-out delivery must not strand an already-authorized generic connection.
await window.myco.storage.remove("code-host-connection-v2:" + created[1].id);
const recovered = await connected.accounts("list");
assert.equal(recovered.length, 2);
assert.ok(storage.has("code-host-connection-v2:" + created[1].id));
assert.equal(
  connectionRows.size,
  2,
  "metadata recovery must preserve authorization",
);
await connected.accounts("remove", { id: created[0].id });
assert.deepEqual(
  (await connected.accounts("list")).map((a) => a.id),
  [created[1].id],
);
console.log("PASS concurrent per-connection metadata and explicit revocation");
