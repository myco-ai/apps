# Schema Studio: offline schema design

This application designs structures and exports drafts. It has no database
connection, credentials, query execution, reverse engineering or SQL importer.
Never claim DDL was applied or inspected against a real database.

Shared collection `diagrams` has records `{title, document}`. `document` is a
JSON **string**, version 1, containing:

```
{
  "version": 1,
  "title": "Example orders",
  "tables": [{
    "id": "accounts", "name": "accounts", "description": "Account ownership",
    "x": 60, "y": 60,
    "columns": [{"id": "account-id", "name": "id", "type": "bigint",
      "nullable": false, "primary": true, "unique": false,
      "default": "", "description": "Stable account identifier"}]
  }],
  "relations": []
}
```

IDs must be globally unique letters/numbers/hyphens/underscores, 1–64 characters.
Table and column names must fit PostgreSQL's 63-byte identifier limit. Supported
types: bigint, integer, smallint, text, varchar(255), boolean, numeric(12,2), uuid,
date, timestamp, timestamptz, jsonb. Defaults are **literal values**, not SQL
expressions or functions. Enter literal text without SQL quotes; for example,
`active` exports as `DEFAULT 'active'`. Empty means no default. Export quotes identifiers
and literals; arbitrary SQL types, functions and fragments are not accepted.

A relation is `{id, fromTable, fromColumn, toTable, toColumn, onDelete}`. The
source is the referencing column, the target the referenced column. `onDelete`
is NO ACTION, RESTRICT, CASCADE or SET NULL. Endpoints must exist, types must
match, and the target must be unique or a single-column primary key. SET NULL
requires a nullable, non-primary source column. Composite primary keys are
supported; composite foreign keys are deferred. Explain ownership, nullability,
uniqueness and deletion behavior in table/column descriptions. Flag assumptions
and have the person review the design before applying anything elsewhere.

Read the full existing record before editing. Preserve table positions and
unrelated content. Use CAS with the current version; new records use
`--if-version 0`. Never overwrite a projected/partial record. The page retains a
local editing draft when a newer shared version arrives; the person can export
JSON, reload the latest record and merge deliberately. UI changes share only
after Save. Draft changes are memory-only until saved or exported.

Limits: 40 tables, 50 columns per table, 200 relationships, 58,000 UTF-8 bytes
for the JSON document. The full serialized `{title, document}` record must also
fit 60,000 UTF-8 bytes; JSON string escaping counts toward that limit. JSON import is this format only, not SQL. Invalid
relationships can be saved as a draft but must be fixed before DDL export.
SVG export uses escaped text, no remote images, scripts or foreign HTML.
Deleting a table/column also removes its related foreign keys in the draft.

The constraints and quoting rules follow the official PostgreSQL references:
[constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) and
[lexical structure](https://www.postgresql.org/docs/current/sql-syntax-lexical.html).
Validation is structural, not execution against a PostgreSQL server; review
literal defaults and deployment-specific limits before applying the exported draft.
