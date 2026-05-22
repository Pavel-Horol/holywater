# Book Catalog API

NestJS + GraphQL API with a searchable book catalog, Redis caching, and per-user rate limiting.

Built on top of [nestjs-graphql-template](https://github.com/DmytroPolhul/nestjs-graphql-template) boilerplate.

---

## Tech Stack

- **NestJS 9** — Apollo Server 4, code-first GraphQL
- **PostgreSQL 12** — TypeORM 0.3, migrations (no `synchronize`)
- **Redis 7** — search result caching + throttler storage
- **JWT** — access + refresh token auth
- **Docker Compose** — full local stack

---

## Quick Start

### Option A — Docker (recommended)

```bash
cp .env-example .env
docker compose up --build
```

Migrations run automatically on app start. Then seed the catalog once:

```bash
npm run seed
```

GraphQL Playground: <http://localhost:8000/graphql>

### Option B — Local

Requirements: Node.js ≥ 20, PostgreSQL, Redis running locally.

```bash
cp .env-example .env        # adjust DB_HOST, REDIS_HOST if needed
npm install
npm run start:dev           # migrations run automatically on first start
npm run seed                # populate 1 000 books + 5 authors
```

---

## Environment Variables

All variables with defaults are optional. Copy `.env-example` and adjust as needed.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8000` | HTTP port |
| `DB_HOST` | `localhost` | Postgres host (`database` inside Docker) |
| `POSTGRES_PORT` | `5432` | Postgres port |
| `POSTGRES_USER` | `postgres` | |
| `POSTGRES_PASSWORD` | `postgres` | |
| `POSTGRES_DB` | `postgres` | |
| `JWT_SECRET` | — | **Required.** Sign key for JWT |
| `JWT_EXPIRE_IN` | `6000` | Access token TTL (seconds) |
| `REDIS_HOST` | `localhost` | Redis host (`redis` inside Docker) |
| `REDIS_PORT` | `6379` | |
| `REDIS_DB` | `0` | |
| `SEARCH_CACHE_TTL_SECONDS` | `60` | How long search results are cached |
| `SEARCH_MIN_QUERY_LENGTH` | `3` | Queries shorter than this surface `QUERY_TOO_SHORT` and skip the DB |
| `SEARCH_MAX_QUERY_LENGTH` | `200` | Queries longer than this are rejected with `BadRequestException` |
| `THROTTLE_TTL_MS` | `60000` | Rate limit window in ms |
| `THROTTLE_LIMIT` | `30` | Max requests per window per user |

---

## Seed Script

Populates the database with **1 000 books**, **5 authors**, and **7 genres**. Safe to re-run — wipes existing catalog data first.

```bash
npm run seed
```

Authors seeded: Leo Tolstoy, Fyodor Dostoevsky, Anton Chekhov, Stephen King, Jane Austen.  
Genres: Fiction, Non-Fiction, Mystery, Sci-Fi, Romance, Biography, History.

---

## GraphQL API

### Authentication

All queries require a JWT access token. Register first, then use the token in the `Authorization` header.

**Register:**

```graphql
mutation {
  register(input: { email: "user@example.com", password: "password123", firstName: "Test", lastName: "Testovchenko" })
}
```

Set header:

```json
{ "Authorization": "Bearer <accessToken>" }
```

---

### `search` Query

The main query. Searches books and authors simultaneously, returns paginated results for each entity type.

**Signature:**

```graphql
search(input: SearchInput): SearchResult
```

**Full input shape:**

```graphql
input SearchInput {
  query: String                   # full-text + prefix + trigram-substring search
  filters: SearchFiltersInput     # optional filters
  booksPagination: PaginationInput
  authorsPagination: PaginationInput
}

input SearchFiltersInput {
  genre: String                   # case-insensitive match against genre name
  publicationYearFrom: Int        # range: 1000–2100
  publicationYearTo: Int
}

input PaginationInput {
  page: Int     # default 1
  pageSize: Int # default 20, max 100
}
```

---

#### Example 1 — Full-text search

```graphql
query {
  search(input: { query: "tolstoy" }) {
    books {
      total
      hasNextPage
      items { title publicationYear author { name } genre { name } }
    }
    authors {
      total
      items { name bio }
    }
  }
}
```

Sample response:

```json
{
  "data": {
    "search": {
      "books": {
        "total": 203,
        "hasNextPage": true,
        "items": [
          { "title": "dolor via", "publicationYear": 1952, "author": { "name": "Leo Tolstoy" }, "genre": { "name": "Fiction" } }
        ]
      },
      "authors": {
        "total": 1,
        "items": [{ "name": "Leo Tolstoy", "bio": "..." }]
      }
    }
  }
}
```

---

#### Example 2 — Filters + pagination

```graphql
query {
  search(input: {
    query: "dolor"
    filters: { genre: "Fiction", publicationYearFrom: 1950, publicationYearTo: 2000 }
    booksPagination: { page: 1, pageSize: 5 }
    authorsPagination: { pageSize: 3 }
  }) {
    books {
      total
      hasNextPage
      items { title publicationYear }
    }
    authors {
      total
      items { name }
    }
  }
}
```

---

#### Example 3 — Prefix / partial / mid-word match

Searching `"king"` finds books by Stephen King and titles/descriptions mentioning "king". Searching `"kin"` works via prefix match (`to_tsquery('kin:*')`). And searching `"lyich"` finds *The Death of Ivan **Ilyich*** — that mid-word case is handled by a pg_trgm ILIKE branch.

```graphql
query {
  search(input: { query: "king" booksPagination: { pageSize: 10 } }) {
    books { total items { title author { name } } }
    authors { total items { name } }
  }
}
```

---

#### Example 4 — Filters only (no text query)

```graphql
query {
  search(input: {
    filters: { genre: "Sci-Fi", publicationYearFrom: 1960, publicationYearTo: 1980 }
  }) {
    books { total items { title publicationYear } }
    authors { total items { name } }
  }
}
```

---

### Search semantics — how the query string is interpreted

For each text query the WHERE clause is an `OR` of three branches per searchable column set (book title/description, author name/bio):

1. **`websearch_to_tsquery`** — exact-token full-text match. Lemmatized (`"running"` matches `"ran"`), AND between tokens, supports `"quoted phrase"` and `-exclusion`. Backed by GIN on `to_tsvector(...)`.
2. **`to_tsquery('token:*')` per token** — prefix match. Lets `"kin"` find `"king"`. Same GIN index.
3. **`ILIKE '%token%'` per token** — mid-word substring match. Lets `"lyich"` find `"Ilyich"`. Backed by GIN `pg_trgm` indexes on `title`, `description`, `name`, `bio`. Per-token AND inside the branch, so `"lyich karen"` requires both substrings to appear in the row.

Branches are OR-combined, so a row matches if it satisfies any branch. Results are ranked by `ts_rank` (full-text relevance), tiebroken by `createdAt DESC`.

Tokens are lowercased, stripped to alphanumeric, and filtered to length ≥ 2 before being fed into FTS / ILIKE — this keeps `to_tsquery` safe from syntax errors and keeps ILIKE patterns from becoming unreasonably permissive.

---

### Empty input policy

`search` is callable with **no arguments**, but in that case it returns an empty `SearchResult` without hitting the database:

```json
{
  "data": {
    "search": {
      "books":   { "total": 0, "hasNextPage": false, "items": [] },
      "authors": { "total": 0, "items": [], "hasNextPage": false },
      "meta":    { "warnings": [] }
    }
  }
}
```

**Why** — a no-arg `search` would mean "return everything", which is both expensive (full `COUNT(*)` over books + authors) and rarely the user's actual intent. A search UI without text or filters should not trigger a server-side scan. Clients that need a full catalog should use dedicated listing queries (not in scope of this task).

**At least one of** `query` (≥ `SEARCH_MIN_QUERY_LENGTH` chars), `filters.genre`, `filters.publicationYearFrom`, or `filters.publicationYearTo` must be provided for the search to execute.

**Short query — `QUERY_TOO_SHORT` warning.** If `query` is non-empty but shorter than `SEARCH_MIN_QUERY_LENGTH` (default 3), the server ignores the text term, still honors any filters, and surfaces a `meta.warnings: ["QUERY_TOO_SHORT"]`. This lets a typing-as-you-go UI distinguish "no matches" from "you haven't typed enough yet" without throwing a hard error:

```graphql
query { search(input: { query: "ab" }) { meta { warnings } books { total } } }
# -> { meta: { warnings: ["QUERY_TOO_SHORT"] }, books: { total: 0 } }
```

---

### Genre filter — exact, case-insensitive

The `genre` filter is matched exactly (case-insensitive) against the genre name in the database. `"Fiction"`, `"fiction"`, and `"FICTION"` all match the seeded `Fiction` genre, but `"fic"`, `"fictin"`, or `"sci fi"` (without the hyphen in `"Sci-Fi"`) **will not**.

**Why** — per the task spec the API uses a single `search` query with a free-form `genre: String` filter, so genre values are passed as plain strings. In production this would be either:

- a typed `enum Genre` registered via `registerEnumType`, or
- a separate `genres: [Genre!]!` query so a client can populate a dropdown of valid values.

Both were avoided to keep the surface area aligned with the spec ("a single complex GraphQL query called `search`").

---

### Nested `Author.books` — top-N cap

The `Author.books` field returns **up to 10 most recent books** per author, not the full catalog. Implemented as a single ranked SQL query (`ROW_NUMBER() OVER (PARTITION BY "authorId" ORDER BY "createdAt" DESC)`) inside the DataLoader, so batching across multiple authors stays at one database round-trip.

**Why** — without a cap, `search { authors { items { books } } }` could pull thousands of rows per response (an author can have an unbounded number of books). Capping at the field level prevents response-size amplification while keeping the convenience of nested access.

**For full pagination** over an author's catalog, use the top-level `search` query with the appropriate `query`/`filters` and `booksPagination`.

---

## Caching Strategy

Search results are cached in Redis with a TTL of `SEARCH_CACHE_TTL_SECONDS` (default 60 s).

**Cache key** — `search:v1:<sha256-of-normalized-input>` (truncated to 16 hex chars). Stable regardless of input property order. The `v1:` prefix is a schema version — bump it whenever the cached `SearchResult` shape changes so old entries don't deserialize into a stale schema.

**Min query length** — queries shorter than `SEARCH_MIN_QUERY_LENGTH` (default 3 chars) with no filters return an empty result immediately, without hitting the DB or Redis. This prevents cache pollution from single-character keystrokes and avoids unnecessary DB load.

**TTL tradeoff** — a 60 s TTL means newly added or updated books may not appear in search results immediately. For a read-heavy catalog this is acceptable; for near-real-time requirements, reduce the TTL or implement cache invalidation on write.

**Cache stampede** — on a cold key, concurrent requests for the same query all miss the cache and hit the DB in parallel (each running both `books` and `authors` search). There is **no SETNX-style request coalescing**. Given the short TTL (60 s) and per-user rate limiting, the cost of a stampede is bounded; for hot keys at higher traffic, add a short-lived in-flight promise map or use a `SETNX`-based lock.

---

## Rate Limiting

Implemented with `@nestjs/throttler` backed by Redis storage (`@nest-lab/throttler-storage-redis`).

**Strategy:** per-user throttling — requests are tracked by `userId` when the user is authenticated, falling back to IP address for anonymous traffic. This prevents a single user from abusing the API while allowing other users full quota.

Limits are configurable via env vars:

- `THROTTLE_LIMIT=30` — max requests per window
- `THROTTLE_TTL_MS=60000` — window size in ms

Rate limiting applies only to the `search` resolver. Auth endpoints (`login`, `register`, `refresh`) are not throttled.

---

## Error handling

A single Apollo `formatError` hook in [app.module.ts](src/app.module.ts) (implementation in [src/common/graphql/format-error.ts](src/common/graphql/format-error.ts)) is the only error filter — there's no separate NestJS `ExceptionFilter`. The reasoning: this app exposes only a GraphQL endpoint, so the Apollo-level hook is the narrowest place to enforce sanitization. Errors are always logged server-side with full context (including stacktrace) via `Logger` before sanitization.

| Class of error | Client sees |
| --- | --- |
| `HttpException` (`BadRequestException`, `UnauthorizedException`, …) | Original `message` + `extensions.code` (`BAD_USER_INPUT`, `UNAUTHENTICATED`, …). Stacktrace stripped. |
| `class-validator` failures | Field-level error message + `BAD_USER_INPUT` code. Stacktrace stripped. |
| TypeORM `QueryFailedError`, `EntityNotFoundError`, … | Generic `{ message: "Database error", code: "INTERNAL_SERVER_ERROR" }`. SQL fragments, constraint names, and table identifiers are never returned. |
| Unhandled `Error` (no code, no HTTP status) | Generic `{ message: "Internal server error", code: "INTERNAL_SERVER_ERROR" }`. |
| GraphQL validation / schema errors | Pass through (e.g. `"Cannot query field X"` + `GRAPHQL_VALIDATION_FAILED`). Stacktrace stripped. |

Stacktraces are stripped **unconditionally** (both top-level `extensions.stacktrace` and the nested `extensions.exception.stacktrace`), regardless of `NODE_ENV`. The development workflow relies on server-side logs, not client-visible stacktraces — this keeps prod-safe behavior the default.

What this filter intentionally does **not** do:

- No per-error correlation/trace IDs (would be the next step in a real-world rollout).
- No granular HTTP-status mapping for DB errors (e.g. UniqueViolation → 409) — all DB errors flatten to one code. Add explicit handling per error class if a specific status is required.
- No structured JSON logging — uses the default NestJS `Logger`.

---

## Testing strategy

Search logic is covered at two levels — they catch different classes of bug, and neither alone is sufficient.

### Unit tests on the repositories (Jest, mocked QueryBuilder)

[book.repository.spec.ts](src/modules/catalog/repositories/book.repository.spec.ts) and [author.repository.spec.ts](src/modules/catalog/repositories/author.repository.spec.ts) inject a fully mocked `QueryBuilder` chain and assert **which builder methods were called with which SQL fragments and params**. They catch regressions like:

- "I added a filter but forgot the `andWhere` for it."
- "I changed a param name and now `:yFrom` doesn't match the binding."
- "I forgot to escape ILIKE wildcards (`%`, `_`) in user input."
- "I'm using `booksPagination` to paginate authors."

They run in milliseconds, don't need Docker, and survive a refactor of the entity layer. **What they do NOT verify**: that the SQL string is valid Postgres, that the GIN indexes are used, that `to_tsvector` lemmatization matches, that the `EXISTS` sub-query joins on the right column.

### E2E tests with a Postgres testcontainer

[catalog.e2e-spec.ts](test/catalog.e2e-spec.ts) spins up a real `postgres:16-alpine` container, runs the actual migrations (including `pg_trgm` extension), seeds a small fixture set, and hits the GraphQL endpoint over HTTP. They catch the things unit tests can't:

- SQL syntax / typo regressions (a misspelled column name in a raw fragment).
- FTS lemmatization behavior (`websearch_to_tsquery` quirks).
- pg_trgm mid-word substring matching actually finding rows.
- Soft-delete semantics, cascading FK behavior.
- The `Author.books` top-N cap enforced end-to-end.
- Throttling and caching at the resolver boundary.

They are slow (≈15 s for the suite — Docker startup dominates) and require Docker on the host, which is why we don't push *every* SQL branch through e2e — only the high-signal scenarios. Branch coverage stays in the fast unit suite.

### Why not just write more e2e?

Because e2e tests fail for many reasons unrelated to your change (container flake, network, migrations, port collisions), they are a poor place to assert fine-grained logic. A failing unit test always tells you *what code is wrong*; a failing e2e tells you *something somewhere broke*. We want both, but pushed to the layer where they're cheapest to diagnose.

---

## Scripts Reference

```bash
npm run start:dev       # dev with watch
npm run build           # compile to dist/
npm run lint            # ESLint --fix
npm run format          # Prettier --write
npm run pre-commit      # lint + format

npm run test            # unit tests
npm run test:cov        # coverage report
npm run test:e2e        # e2e tests

npm run seed            # populate DB with sample data

npm run mc NAME=<name>  # create empty migration
npm run mg NAME=<name>  # generate migration from entity diff
npm run mr              # run pending migrations
npm run mre             # revert last migration
```

---

## Project Structure

```text
src/
├── common/                  # Shared decorators, enums, pagination DTOs
├── config/                  # ORM config, AppConfig module
├── database/
│   ├── migrations/          # TypeORM migration files
│   └── seeds/               # seed-catalog.ts
└── modules/
    ├── auth/                # JWT auth, guards, strategies
    ├── baseModule/          # BaseSchema, CrudRepository<T>, BaseService<T>
    ├── cache/               # SearchCacheService (Redis)
    ├── catalog/             # Book, Author, Genre — search resolver + DataLoaders
    ├── redis/               # RedisService (ioredis)
    ├── throttler/           # GqlUserThrottlerGuard
    └── user/                # User CRUD
```
