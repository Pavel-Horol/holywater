import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestled/config';

import { RedisService } from '../redis/redis.service';
import { SearchCacheService } from './search-cache.service';
import { NormalizedSearchArgs } from '../catalog/types/normalized-search-args.type';
import { SearchResult } from '../catalog/dto/search-result.object';

// ---------- helpers ----------

function makeArgs(
  overrides: Partial<NormalizedSearchArgs> = {},
): NormalizedSearchArgs {
  return {
    query: 'tolstoy',
    hasQuery: true,
    prefixQuery: 'tolstoy:*',
    tokens: ['tolstoy'],
    filters: {
      genre: undefined,
      publicationYearFrom: undefined,
      publicationYearTo: undefined,
    },
    hasFilters: false,
    booksPagination: { page: 1, pageSize: 20 },
    authorsPagination: { page: 1, pageSize: 20 },
    warnings: [],
    ...overrides,
  };
}

const emptyResult: SearchResult = {
  books: { items: [], total: 0, hasNextPage: false },
  authors: { items: [], total: 0, hasNextPage: false },
  meta: { warnings: [] },
};

// ---------- suite ----------

describe('SearchCacheService', () => {
  let service: SearchCacheService;
  let redisMock: { get: jest.Mock; set: jest.Mock };

  beforeEach(async () => {
    redisMock = { get: jest.fn(), set: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SearchCacheService,
        {
          provide: RedisService,
          useValue: redisMock,
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockImplementation((key: string, def: unknown) => {
              if (key === 'SEARCH_CACHE_TTL_SECONDS') return 60;
              if (key === 'SEARCH_MIN_QUERY_LENGTH') return 3;
              return def;
            }),
          },
        },
      ],
    }).compile();

    service = module.get<SearchCacheService>(SearchCacheService);
  });

  // ──────────────────────────────────────────────
  // buildKey
  // ──────────────────────────────────────────────
  describe('buildKey', () => {
    it('returns null when hasQuery=false and no filters', () => {
      const key = service.buildKey(
        makeArgs({ query: '', hasQuery: false, hasFilters: false }),
      );
      expect(key).toBeNull();
    });

    it('returns null for empty query with no filters', () => {
      const key = service.buildKey(
        makeArgs({ query: '', hasQuery: false, hasFilters: false }),
      );
      expect(key).toBeNull();
    });

    it('returns a search:-prefixed string for query >= minLength', () => {
      const key = service.buildKey(makeArgs({ query: 'tolstoy' }));
      expect(key).toMatch(/^search:/);
    });

    it('returns a key for short query when hasFilters=true', () => {
      const key = service.buildKey(
        makeArgs({
          query: 'ab',
          hasFilters: true,
          filters: { genre: 'fiction' },
        }),
      );
      expect(key).not.toBeNull();
      expect(key).toMatch(/^search:/);
    });

    it('produces the same hash for identical args (stability)', () => {
      const args = makeArgs({ query: 'tolstoy' });
      expect(service.buildKey(args)).toBe(service.buildKey(args));
    });

    it('produces different hashes for different queries', () => {
      const k1 = service.buildKey(makeArgs({ query: 'tolstoy' }));
      const k2 = service.buildKey(makeArgs({ query: 'dostoevsky' }));
      expect(k1).not.toBe(k2);
    });

    it('hash is stable regardless of NormalizedSearchArgs property insertion order', () => {
      const a1 = makeArgs({
        query: 'tolstoy',
        booksPagination: { page: 1, pageSize: 20 },
      });
      const a2: NormalizedSearchArgs = {
        booksPagination: { pageSize: 20, page: 1 },
        authorsPagination: { page: 1, pageSize: 20 },
        filters: {
          genre: undefined,
          publicationYearFrom: undefined,
          publicationYearTo: undefined,
        },
        hasFilters: false,
        hasQuery: true,
        prefixQuery: 'tolstoy:*',
        tokens: ['tolstoy'],
        query: 'tolstoy',
        warnings: [],
      };
      expect(service.buildKey(a1)).toBe(service.buildKey(a2));
    });

    it('produces different keys for different pagination', () => {
      const k1 = service.buildKey(
        makeArgs({ booksPagination: { page: 1, pageSize: 10 } }),
      );
      const k2 = service.buildKey(
        makeArgs({ booksPagination: { page: 2, pageSize: 10 } }),
      );
      expect(k1).not.toBe(k2);
    });
  });

  // ──────────────────────────────────────────────
  // get
  // ──────────────────────────────────────────────
  describe('get', () => {
    it('returns null on cache miss (redis returns null)', async () => {
      redisMock.get.mockResolvedValue(null);
      const result = await service.get(makeArgs());
      expect(result).toBeNull();
    });

    it('returns parsed SearchResult on cache hit', async () => {
      redisMock.get.mockResolvedValue(JSON.stringify(emptyResult));
      const result = await service.get(makeArgs());
      expect(result).toEqual(emptyResult);
    });

    it('calls redis.get with the correct key', async () => {
      redisMock.get.mockResolvedValue(null);
      const args = makeArgs();
      const expectedKey = service.buildKey(args);
      await service.get(args);
      expect(redisMock.get).toHaveBeenCalledWith(expectedKey);
    });

    it('returns null and does NOT call redis when key is null (no query, no filters)', async () => {
      const result = await service.get(
        makeArgs({ query: '', hasQuery: false, hasFilters: false }),
      );
      expect(result).toBeNull();
      expect(redisMock.get).not.toHaveBeenCalled();
    });

    it('swallows redis errors and returns null', async () => {
      redisMock.get.mockRejectedValue(new Error('Redis down'));
      await expect(service.get(makeArgs())).resolves.toBeNull();
    });
  });

  // ──────────────────────────────────────────────
  // set
  // ──────────────────────────────────────────────
  describe('set', () => {
    it('calls redis.set with key, JSON payload, and correct TTL', async () => {
      redisMock.set.mockResolvedValue('OK');
      const args = makeArgs();
      await service.set(args, emptyResult);
      expect(redisMock.set).toHaveBeenCalledWith(
        expect.stringMatching(/^search:/),
        JSON.stringify(emptyResult),
        60,
      );
    });

    it('does nothing when key is null (no query, no filters)', async () => {
      await service.set(
        makeArgs({ query: '', hasQuery: false, hasFilters: false }),
        emptyResult,
      );
      expect(redisMock.set).not.toHaveBeenCalled();
    });

    it('swallows redis errors silently', async () => {
      redisMock.set.mockRejectedValue(new Error('Redis down'));
      await expect(
        service.set(makeArgs(), emptyResult),
      ).resolves.toBeUndefined();
    });
  });
});
