# API Lab: non-sensitive templates only

People keep request collections locally and send one request manually. The app
requires a host-confirmed isolated origin. Request URLs, private query values,
JSON bodies, credential handles and responses are never shared page records.
Responses are memory-only and disappear on changing the request or closing the
page. Request collections are saved explicitly in account/page-scoped IndexedDB.
A storage failure never falls back to shared data.

Agents may write **non-sensitive request templates** in `templates` records:
`title`, `method`, `url`, `query` (JSON object with string values), `headers`
(same format), `body` (JSON text or empty), and `description`.
Use reserved example domains and fictional sample values. Never include real
credentials, personal data, secret query values or private service responses.
A person explicitly copies a template into their local editor, checks it, and
clicks Send. Creating/changing a record never sends a request. There are no
agent actions for HTTP execution, scripts or collection runners.

Read existing records before editing; use full-record CAS writes with the
current version, or `--if-version 0` for a new record. Explain what a template
would do, especially POST/PUT/PATCH/DELETE; do not promise a server-side outcome.

Anonymous requests use the existing host network bridge and approval flow.
Only Accept, Accept-Language, Content-Type, If-None-Match, If-Modified-Since and
X-Request-ID are accepted as custom headers. Cookies and pasted authentication
headers are not supported. Private values belong in the person's local editor,
not in a template. Do not ask the person to paste a token into this page.

Bearer credentials are entered only in the host-owned dialog. The local opaque
handle is bound to this page/account/application and exact approved path. Per
the existing SDK, it permits GET/HEAD only, with a matching origin, separate
query values, no body or redirects. Other methods require an anonymous request;
there is no workaround for adding an Authorization header. Old or unsupported
hosts cannot connect credentials. Every request still needs network permission.

The network phase has a 15-second timeout and 1 MiB response cap. Displayed
duration measures the host round trip, including any permission-dialog wait; JSON bodies
are capped at 256 KiB. No request is retried automatically. An HTTP error status
is displayed as a response. Connection errors use generic messages to avoid
copying request secrets into logs or UI errors. Binary responses display as
Base64; HTML is displayed as text and never executed. Discarding a late response
is not proof a server-side operation was cancelled.

Deferred: OAuth flows, Cookie sessions, pre/post scripts, automated batch runs,
response persistence, collection export and authentication for write methods.
