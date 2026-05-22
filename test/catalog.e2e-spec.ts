/**
 * Catalog E2E — Phase 8 §7
 *
 * Requires Docker for PostgreSQL testcontainer.
 * Redis is replaced with ioredis-mock (in-memory).
 */

// ─── Env vars must be set before any AppModule import triggers
//     TypeOrmModule.forRoot(getTypeORMConfig()) evaluation.
//     We override the DataSource provider below, but the module
//     class decorator fires on first require(), so we pre-set
//     placeholders; the real container values are applied before
//     app.init() via the factory override.
process.env.DB_HOST = 'localhost';
process.env.POSTGRES_PORT = '5432';
process.env.POSTGRES_USER = 'test';
process.env.POSTGRES_PASSWORD = 'test';
process.env.POSTGRES_DB = 'test';
process.env.JWT_SECRET = 'e2e-test-secret-key-32chars-long!!';
process.env.JWT_EXPIRE_IN = '3600';
process.env.THROTTLE_LIMIT = '30';
process.env.THROTTLE_TTL_MS = '60000';
process.env.SEARCH_CACHE_TTL_SECONDS = '60';
process.env.SEARCH_MIN_QUERY_LENGTH = '3';
process.env.SEARCH_MAX_QUERY_LENGTH = '200';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import * as cookieParser from 'cookie-parser';
import * as request from 'supertest';
import { DataSource, Repository } from 'typeorm';

import { AppModule } from '../src/app.module';
import { Author } from '../src/modules/catalog/entities/author.entity';
import { Book } from '../src/modules/catalog/entities/book.entity';
import { Genre } from '../src/modules/catalog/entities/genre.entity';
import { RedisService } from '../src/modules/redis/redis.service';
import { Migrations1760089620416 } from '../src/database/migrations/1760089620416-users';
import { CreateCatalog1779321600000 } from '../src/database/migrations/1779321600000-create-catalog';
import { AddTrgmIndexes1779500000000 } from '../src/database/migrations/1779500000000-add-trgm-indexes';
import { User } from '../src/modules/user/entities/user.entity';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const RedisMock = require('ioredis-mock');

// ─── In-memory throttler storage ─────────────────────────────────────────────
// ThrottlerStorageRedisService checks `instanceof ioredis.Redis`, which
// ioredis-mock doesn't satisfy; it then creates a real Redis connection.
// We bypass this entirely with a simple counter map.

interface ThrottleRecord {
  hits: number;
  expiresAt: number;
  blocked: boolean;
  blockedUntil: number;
}

class InMemoryThrottlerStorage {
  private readonly records = new Map<string, ThrottleRecord>();

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ) {
    const hitKey = `${key}:${throttlerName}`;
    const now = Date.now();
    const numLimit = Number(limit); // config may return string from env

    let rec = this.records.get(hitKey);
    if (!rec || rec.expiresAt < now) {
      rec = { hits: 1, expiresAt: now + ttl, blocked: false, blockedUntil: 0 };
      this.records.set(hitKey, rec);
    } else {
      rec.hits++;
      if (!rec.blocked && rec.hits > numLimit) {
        rec.blocked = true;
        rec.blockedUntil = now + blockDuration;
      }
    }

    return {
      totalHits: rec.hits,
      timeToExpire: Math.max(0, Math.ceil((rec.expiresAt - now) / 1000)),
      isBlocked: rec.blocked,
      timeToBlockExpire: rec.blocked
        ? Math.max(0, Math.ceil((rec.blockedUntil - now) / 1000))
        : 0,
    };
  }

  reset() {
    this.records.clear();
  }
}

// ─── GraphQL helpers ──────────────────────────────────────────────────────────

const GQL = '/graphql';

function gqlRequest(
  app: INestApplication,
  query: string,
  variables?: Record<string, unknown>,
  token?: string,
) {
  const req = request(app.getHttpServer())
    .post(GQL)
    .set('Content-Type', 'application/json');
  if (token) req.set('Authorization', `Bearer ${token}`);
  return req.send({ query, variables });
}

const SEARCH_QUERY = `
  query Search($input: SearchInput) {
    search(input: $input) {
      books {
        items { id title publicationYear }
        total
        hasNextPage
      }
      authors {
        items { id name }
        total
        hasNextPage
      }
    }
  }
`;

const SEARCH_WITH_BOOKS_QUERY = `
  query Search($input: SearchInput) {
    search(input: $input) {
      authors {
        items {
          id
          name
          books { id title }
        }
      }
    }
  }
`;

// ─── Suite ───────────────────────────────────────────────────────────────────

describe('Catalog E2E', () => {
  let app: INestApplication;
  let container: StartedPostgreSqlContainer;
  let dataSource: DataSource;
  let redisMock: InstanceType<typeof RedisMock>;
  const throttlerStorage = new InMemoryThrottlerStorage();

  // auth tokens
  let mainToken: string;
  let throttleToken: string;

  // ─── Setup / Teardown ────────────────────────────────────────────────────

  beforeAll(async () => {
    // 1. Start PostgreSQL container
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('test_catalog')
      .withUsername('e2e_user')
      .withPassword('e2e_pass')
      .start();

    redisMock = new RedisMock();

    // 2. Build a DataSource pointing at the container
    const testDsOptions = {
      type: 'postgres' as const,
      host: container.getHost(),
      port: container.getMappedPort(5432),
      username: container.getUsername(),
      password: container.getPassword(),
      database: container.getDatabase(),
      entities: [Book, Author, Genre, User],
      migrations: [
        Migrations1760089620416,
        CreateCatalog1779321600000,
        AddTrgmIndexes1779500000000,
      ],
      synchronize: false,
    };

    dataSource = new DataSource(testDsOptions);
    await dataSource.initialize();
    await dataSource.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    await dataSource.runMigrations();

    // 3. Create the NestJS app, overriding DataSource, RedisService, and
    //    ThrottlerStorage (ioredis-mock fails instanceof check in
    //    ThrottlerStorageRedisService, which then creates a real Redis client)
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(getDataSourceToken())
      .useValue(dataSource)
      .overrideProvider(RedisService)
      .useValue({
        client: redisMock,
        onModuleDestroy: jest.fn(),
        get: (key: string) => redisMock.get(key),
        set: (key: string, value: string, ttlSeconds: number) =>
          redisMock.set(key, value, 'EX', ttlSeconds),
        del: (key: string) => redisMock.del(key),
      })
      .overrideProvider(ThrottlerStorage)
      .useValue(throttlerStorage)
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();

    // 4. Seed genres and authors
    const genreRepo = app.get<Repository<Genre>>(getRepositoryToken(Genre));
    const authorRepo = app.get<Repository<Author>>(getRepositoryToken(Author));
    const bookRepo = app.get<Repository<Book>>(getRepositoryToken(Book));

    const [fiction, scifi] = await genreRepo.save([
      { name: 'Fiction' },
      { name: 'Sci-Fi' },
    ]);
    const [tolstoy, king, chekhov] = await authorRepo.save([
      { name: 'Leo Tolstoy', bio: 'Russian novelist known for War and Peace.' },
      { name: 'Stephen King', bio: 'American author of horror and fantasy.' },
      {
        name: 'Anton Chekhov',
        bio: 'Russian short-story writer and playwright.',
      },
    ]);

    await bookRepo.save([
      // Tolstoy — Fiction
      {
        title: 'War and Peace',
        description: 'Epic novel by Tolstoy',
        publicationYear: 1869,
        authorId: tolstoy.id,
        genreId: fiction.id,
      },
      {
        title: 'Anna Karenina',
        description: 'Novel by Tolstoy about love',
        publicationYear: 1877,
        authorId: tolstoy.id,
        genreId: fiction.id,
      },
      {
        title: 'The Death of Ivan Ilyich',
        description: 'Short novel by Tolstoy',
        publicationYear: 1886,
        authorId: tolstoy.id,
        genreId: fiction.id,
      },
      // King — Sci-Fi
      {
        title: 'IT',
        description: 'Horror story by Stephen King',
        publicationYear: 1986,
        authorId: king.id,
        genreId: scifi.id,
      },
      // Chekhov — Fiction (year 1895–1898, no "tolstoy" in title/bio)
      {
        title: 'The Seagull',
        description: 'Play by Chekhov',
        publicationYear: 1895,
        authorId: chekhov.id,
        genreId: fiction.id,
      },
      {
        title: 'Uncle Vanya',
        description: 'Play by Chekhov about Russian life',
        publicationYear: 1898,
        authorId: chekhov.id,
        genreId: fiction.id,
      },
    ]);

    // 5. Register main test user and get token
    const regRes = await gqlRequest(
      app,
      `
      mutation {
        register(input: {
          firstName: "Test"
          lastName: "User"
          email: "test@e2e.com"
          password: "Password123!"
          status: true
          role: WRITER
        })
      }
    `,
    );
    if (!regRes.body?.data?.register) {
      throw new Error(`Register failed: ${JSON.stringify(regRes.body)}`);
    }
    mainToken = regRes.body.data.register;

    // Register throttle test user
    const throttleRegRes = await gqlRequest(
      app,
      `
      mutation {
        register(input: {
          firstName: "Throttle"
          lastName: "Tester"
          email: "throttle@e2e.com"
          password: "Password123!"
          status: true
          role: WRITER
        })
      }
    `,
    );
    if (!throttleRegRes.body?.data?.register) {
      throw new Error(
        `Throttle register failed: ${JSON.stringify(throttleRegRes.body)}`,
      );
    }
    throttleToken = throttleRegRes.body.data.register;
  }, 180_000);

  afterAll(async () => {
    await app?.close(); // NestJS calls dataSource.destroy() via TypeORM lifecycle
    await container?.stop();
  });

  // ─── Helper ──────────────────────────────────────────────────────────────

  function search(input: Record<string, unknown> = {}, token = mainToken) {
    return gqlRequest(app, SEARCH_QUERY, { input }, token);
  }

  // ─── Tests ───────────────────────────────────────────────────────────────

  it('finds mid-word substring matches via pg_trgm ILIKE fallback', async () => {
    // FTS+prefix on its own cannot find "lyich" inside "Ilyich" — the GIN
    // trigram index + ILIKE branch is what makes this work.
    const SUBSTRING_QUERY = `
      query Search($input: SearchInput) {
        search(input: $input) {
          books { items { title } total }
        }
      }
    `;
    const res = await gqlRequest(
      app,
      SUBSTRING_QUERY,
      { input: { query: 'lyich' } },
      mainToken,
    );

    expect(res.body.errors).toBeUndefined();
    const titles: string[] = res.body.data.search.books.items.map(
      (b: { title: string }) => b.title,
    );
    expect(titles).toContain('The Death of Ivan Ilyich');
  });

  it('emits QUERY_TOO_SHORT warning when query is below SEARCH_MIN_QUERY_LENGTH', async () => {
    const META_QUERY = `
      query Search($input: SearchInput) {
        search(input: $input) {
          meta { warnings }
          books { total }
          authors { total }
        }
      }
    `;
    const res = await gqlRequest(
      app,
      META_QUERY,
      { input: { query: 'ab' } },
      mainToken,
    );

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.search.meta.warnings).toContain('QUERY_TOO_SHORT');
    expect(res.body.data.search.books.total).toBe(0);
    expect(res.body.data.search.authors.total).toBe(0);
  });

  it('emits no warnings for a valid-length query', async () => {
    const META_QUERY = `
      query Search($input: SearchInput) {
        search(input: $input) { meta { warnings } }
      }
    `;
    const res = await gqlRequest(
      app,
      META_QUERY,
      { input: { query: 'tolstoy' } },
      mainToken,
    );

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.search.meta.warnings).toEqual([]);
  });

  it('returns books and authors matching a text query', async () => {
    const res = await search({ query: 'tolstoy' });

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();

    const { books, authors } = res.body.data.search;
    expect(books.total).toBeGreaterThanOrEqual(3); // 3 Tolstoy books match
    expect(books.items.length).toBeGreaterThan(0);
    // Author "Leo Tolstoy" matches FTS on author.name
    const authorNames: string[] = authors.items.map(
      (a: { name: string }) => a.name,
    );
    expect(authorNames).toContain('Leo Tolstoy');
  });

  it('returns empty results when no query and no filters', async () => {
    const res = await search({});

    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
    const { books, authors } = res.body.data.search;
    expect(books.total).toBe(0);
    expect(books.items).toHaveLength(0);
    expect(authors.total).toBe(0);
    expect(authors.items).toHaveLength(0);
  });

  it('filters books by genre and includes only matching authors via EXISTS', async () => {
    const res = await search({ filters: { genre: 'Fiction' } });

    expect(res.body.errors).toBeUndefined();
    const { books, authors } = res.body.data.search;

    // Only Fiction books
    expect(books.total).toBe(5); // 3 Tolstoy + 2 Chekhov
    // No Sci-Fi books (IT by King)
    const titles: string[] = books.items.map((b: { title: string }) => b.title);
    expect(titles).not.toContain('IT');

    // Only authors with Fiction books
    const authorNames: string[] = authors.items.map(
      (a: { name: string }) => a.name,
    );
    expect(authorNames).toContain('Leo Tolstoy');
    expect(authorNames).toContain('Anton Chekhov');
    expect(authorNames).not.toContain('Stephen King');
  });

  it('filters books by year range', async () => {
    // Only books published after 1900
    const res = await search({ filters: { publicationYearFrom: 1900 } });

    expect(res.body.errors).toBeUndefined();
    const { books } = res.body.data.search;
    expect(books.total).toBe(1); // only IT (1986)
    expect(books.items[0].title).toBe('IT');
    books.items.forEach((b: { publicationYear: number }) => {
      expect(b.publicationYear).toBeGreaterThanOrEqual(1900);
    });
  });

  it('excludes authors that have no books matching the active filter', async () => {
    // Genre=Sci-Fi → King has Sci-Fi books, Tolstoy & Chekhov do not
    const res = await search({ filters: { genre: 'Sci-Fi' } });

    expect(res.body.errors).toBeUndefined();
    const { authors } = res.body.data.search;
    const authorNames: string[] = authors.items.map(
      (a: { name: string }) => a.name,
    );
    expect(authorNames).toContain('Stephen King');
    expect(authorNames).not.toContain('Leo Tolstoy');
    expect(authorNames).not.toContain('Anton Chekhov');
  });

  it('returns different items on page 2 vs page 1', async () => {
    const page1 = await search({
      query: 'tolstoy',
      booksPagination: { page: 1, pageSize: 1 },
    });
    const page2 = await search({
      query: 'tolstoy',
      booksPagination: { page: 2, pageSize: 1 },
    });

    const id1 = page1.body.data.search.books.items[0]?.id;
    const id2 = page2.body.data.search.books.items[0]?.id;
    expect(id1).toBeDefined();
    expect(id2).toBeDefined();
    expect(id1).not.toBe(id2);
  });

  it('serves second identical request from cache (no DB query)', async () => {
    const bookRepo = app.get<Repository<Book>>(getRepositoryToken(Book));
    const qbSpy = jest.spyOn(bookRepo, 'createQueryBuilder');

    // Use a unique query to avoid hitting a previous test's cache key
    const uniqueInput = { query: 'karenina' };

    // First request — populates cache
    await search(uniqueInput);
    const firstCallCount = qbSpy.mock.calls.length;
    expect(firstCallCount).toBeGreaterThan(0);

    qbSpy.mockClear();

    // Second identical request — must be served from cache
    await search(uniqueInput);
    expect(qbSpy).not.toHaveBeenCalled();

    qbSpy.mockRestore();
  });

  it('returns UNAUTHENTICATED error when no token is provided', async () => {
    const res = await gqlRequest(app, SEARCH_QUERY, {
      input: { query: 'tolstoy' },
    });

    expect(res.status).toBe(200); // GraphQL always returns 200
    expect(res.body.errors).toBeDefined();
    expect(res.body.errors.length).toBeGreaterThan(0);
    // NestJS/Apollo maps 401 UnauthorizedException to UNAUTHENTICATED
    const code: string = res.body.errors[0].extensions?.code ?? '';
    expect(code.toUpperCase()).toMatch(/UNAUTH/);
  });

  it('throttles after THROTTLE_LIMIT requests from the same user', async () => {
    const LIMIT = 30;
    let throttled = false;

    for (let i = 1; i <= LIMIT + 1; i++) {
      const res = await search({ query: 'tolstoy' }, throttleToken);
      if (res.body.errors?.length) {
        const code: string = res.body.errors[0].extensions?.code ?? '';
        // @nestjs/apollo maps HTTP 429 to: code=INTERNAL_SERVER_ERROR, status=429
        // message is "ThrottlerException: Too Many Requests"
        const httpStatus: number = res.body.errors[0].extensions?.status ?? 0;
        const msg: string = res.body.errors[0].message ?? '';
        if (
          httpStatus === 429 ||
          msg.toUpperCase().includes('TOO MANY') ||
          msg.toUpperCase().includes('THROTTL') ||
          code.toUpperCase().includes('TOO_MANY') ||
          code.toUpperCase().includes('THROTTL')
        ) {
          throttled = true;
          break;
        }
        // Unexpected error on requests before the limit — fail fast with context
        if (i <= LIMIT) {
          throw new Error(
            `Request ${i}/${LIMIT} failed unexpectedly: ${msg} (code: ${code})`,
          );
        }
      }
    }

    expect(throttled).toBe(true);
  }, 60_000);

  it('DataLoader batches all author book lookups into a single query (no N+1)', async () => {
    const bookRepo = app.get<Repository<Book>>(getRepositoryToken(Book));
    const querySpy = jest.spyOn(bookRepo, 'query');

    // Request that resolves `books` field on multiple authors
    const res = await gqlRequest(
      app,
      SEARCH_WITH_BOOKS_QUERY,
      { input: { filters: { genre: 'Fiction' } } },
      mainToken,
    );

    expect(res.body.errors).toBeUndefined();
    const authorItems = res.body.data.search.authors.items;
    // Multiple authors returned → DataLoader should batch into 1 ranked query
    expect(authorItems.length).toBeGreaterThan(1);

    // Top-N loader runs a single ranked query for all authors
    const batchedCalls = querySpy.mock.calls.filter(
      ([sql]) =>
        typeof sql === 'string' &&
        /PARTITION BY/i.test(sql) &&
        /books/i.test(sql),
    );
    expect(batchedCalls).toHaveLength(1);

    // Per-author cap is enforced (MAX_BOOKS_PER_AUTHOR = 10)
    for (const author of authorItems) {
      expect(author.books.length).toBeLessThanOrEqual(10);
    }

    querySpy.mockRestore();
  });

  it('caps Author.books at 10 even when the author has more books', async () => {
    const authorRepo = app.get<Repository<Author>>(getRepositoryToken(Author));
    const bookRepo = app.get<Repository<Book>>(getRepositoryToken(Book));
    const genreRepo = app.get<Repository<Genre>>(getRepositoryToken(Genre));

    const fiction = await genreRepo.findOneBy({ name: 'Fiction' });
    const prolific = await authorRepo.save({
      name: 'Prolific Writer',
      bio: 'Has written a very large number of books for cap-test purposes.',
    });

    const extraBooks = Array.from({ length: 15 }, (_, i) => ({
      title: `Cap Test Book ${i + 1}`,
      description: 'cap test',
      publicationYear: 2000 + i,
      authorId: prolific.id,
      genreId: fiction!.id,
    }));
    await bookRepo.save(extraBooks);

    try {
      const res = await gqlRequest(
        app,
        SEARCH_WITH_BOOKS_QUERY,
        { input: { query: 'prolific' } },
        mainToken,
      );

      expect(res.body.errors).toBeUndefined();
      const author = res.body.data.search.authors.items.find(
        (a: { name: string }) => a.name === 'Prolific Writer',
      );
      expect(author).toBeDefined();
      expect(author.books.length).toBe(10);
    } finally {
      await bookRepo.delete({ authorId: prolific.id });
      await authorRepo.delete({ id: prolific.id });
    }
  });

  // ─── Error formatting ────────────────────────────────────────────────────

  it('surfaces BadRequestException with a 4xx-style code and no stacktrace', async () => {
    const res = await search({
      filters: { publicationYearFrom: 2020, publicationYearTo: 2010 },
    });

    expect(res.body.errors).toBeDefined();
    const err = res.body.errors[0];
    const code: string = err.extensions?.code ?? '';
    // Could be BAD_REQUEST or BAD_USER_INPUT depending on Apollo/Nest version —
    // we only assert it's NOT a 5xx-coded error.
    expect(code).not.toBe('INTERNAL_SERVER_ERROR');
    expect(code.length).toBeGreaterThan(0);
    // Stacktrace must never reach the client.
    expect(err.extensions?.stacktrace).toBeUndefined();
    expect(err.extensions?.exception?.stacktrace).toBeUndefined();
  });

  it('strips stacktrace from validation errors (BAD_USER_INPUT path)', async () => {
    // Trigger class-validator failure: publicationYearFrom out of [1000, 2100]
    const res = await search({ filters: { publicationYearFrom: 500 } });
    expect(res.body.errors).toBeDefined();
    const err = res.body.errors[0];
    expect(err.extensions?.stacktrace).toBeUndefined();
    expect(err.extensions?.exception?.stacktrace).toBeUndefined();
  });
});
