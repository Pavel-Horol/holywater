import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestled/config';

import { SearchCacheService } from '../cache/search-cache.service';
import { SearchService } from './search.service';
import { AuthorRepository } from './repositories/author.repository';
import { BookRepository } from './repositories/book.repository';
import { SearchInput } from './dto/search-args.input';
import { SearchWarningCode } from './dto/search-warning-code.enum';
import { NormalizedSearchArgs } from './types/normalized-search-args.type';

// ---------- helpers ----------

function makeNormalized(
  overrides: Partial<NormalizedSearchArgs> = {},
): NormalizedSearchArgs {
  return {
    query: 'tolstoy',
    hasQuery: true,
    prefixQuery: 'tolstoy:*',
    tokens: ['tolstoy'],
    filters: {},
    hasFilters: false,
    booksPagination: { page: 1, pageSize: 20 },
    authorsPagination: { page: 1, pageSize: 20 },
    warnings: [],
    ...overrides,
  };
}

// ---------- suite ----------

describe('SearchService', () => {
  let service: SearchService;
  let bookRepoMock: { search: jest.Mock };
  let authorRepoMock: { search: jest.Mock };
  let cacheMock: { get: jest.Mock; set: jest.Mock };

  beforeEach(async () => {
    bookRepoMock = {
      search: jest
        .fn()
        .mockResolvedValue({ items: [{ id: 'b1' }, { id: 'b2' }], total: 25 }),
    };
    authorRepoMock = {
      search: jest.fn().mockResolvedValue({ items: [{ id: 'a1' }], total: 15 }),
    };
    cacheMock = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SearchService,
        { provide: BookRepository, useValue: bookRepoMock },
        { provide: AuthorRepository, useValue: authorRepoMock },
        { provide: SearchCacheService, useValue: cacheMock },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockImplementation((key: string, def: unknown) => {
              if (key === 'SEARCH_MIN_QUERY_LENGTH') return 3;
              if (key === 'SEARCH_MAX_QUERY_LENGTH') return 200;
              return def;
            }),
          },
        },
      ],
    }).compile();

    service = module.get<SearchService>(SearchService);
  });

  // ──────────────────────────────────────────────
  // normalize
  // ──────────────────────────────────────────────
  describe('normalize', () => {
    const n = (args: SearchInput) => (service as any).normalize(args);

    it('clamps page < 1 to 1', () => {
      const r = n({
        booksPagination: { page: 0 },
        authorsPagination: { page: -5 },
      });
      expect(r.booksPagination.page).toBe(1);
      expect(r.authorsPagination.page).toBe(1);
    });

    it('clamps pageSize > 100 to 100', () => {
      const r = n({
        booksPagination: { pageSize: 999 },
        authorsPagination: { pageSize: 101 },
      });
      expect(r.booksPagination.pageSize).toBe(100);
      expect(r.authorsPagination.pageSize).toBe(100);
    });

    it('defaults missing page/pageSize', () => {
      const r = n({});
      expect(r.booksPagination).toEqual({ page: 1, pageSize: 20 });
      expect(r.authorsPagination).toEqual({ page: 1, pageSize: 20 });
    });

    it('trims and lowercases query', () => {
      const r = n({ query: '  LEO TOLSTOY  ' });
      expect(r.query).toBe('leo tolstoy');
    });

    it('lowercases genre filter', () => {
      const r = n({ filters: { genre: '  Fiction  ' } });
      expect(r.filters.genre).toBe('fiction');
    });

    it('throws when yearFrom > yearTo', () => {
      expect(() =>
        n({ filters: { publicationYearFrom: 2020, publicationYearTo: 2010 } }),
      ).toThrow(BadRequestException);
    });

    it('throws when query exceeds SEARCH_MAX_QUERY_LENGTH', () => {
      expect(() => n({ query: 'a'.repeat(201) })).toThrow(BadRequestException);
    });

    it('accepts query at exactly SEARCH_MAX_QUERY_LENGTH', () => {
      expect(() => n({ query: 'a'.repeat(200) })).not.toThrow();
    });

    it('does not throw when yearFrom === yearTo', () => {
      expect(() =>
        n({ filters: { publicationYearFrom: 2010, publicationYearTo: 2010 } }),
      ).not.toThrow();
    });

    it('sets hasQuery=true when query has tokens', () => {
      expect(n({ query: 'tolstoy' }).hasQuery).toBe(true);
    });

    it('sets hasQuery=false for blank query', () => {
      expect(n({ query: '   ' }).hasQuery).toBe(false);
      expect(n({}).hasQuery).toBe(false);
    });

    it('sets hasFilters=true when genre provided', () => {
      expect(n({ filters: { genre: 'fiction' } }).hasFilters).toBe(true);
    });

    it('sets hasFilters=true when yearFrom provided', () => {
      expect(n({ filters: { publicationYearFrom: 2000 } }).hasFilters).toBe(
        true,
      );
    });

    it('sets hasFilters=false with no filters', () => {
      expect(n({ query: 'test' }).hasFilters).toBe(false);
    });

    it('emits QUERY_TOO_SHORT warning when raw query is below min length', () => {
      const r = n({ query: 'ab' });
      expect(r.warnings).toContain(SearchWarningCode.QUERY_TOO_SHORT);
      expect(r.hasQuery).toBe(false);
    });

    it('does not emit QUERY_TOO_SHORT when query is empty', () => {
      expect(n({}).warnings).toEqual([]);
      expect(n({ query: '   ' }).warnings).toEqual([]);
    });

    it('does not emit QUERY_TOO_SHORT for valid-length queries', () => {
      expect(n({ query: 'tolstoy' }).warnings).toEqual([]);
    });

    it('exposes safe tokens (alphanumeric, lowercased, length >= 2)', () => {
      const r = n({ query: 'Leo  TOLSTOY!' });
      expect(r.tokens).toEqual(['leo', 'tolstoy']);
    });

    it('strips non-alphanumeric and drops 1-char tokens', () => {
      const r = n({ query: 'a-b-c' });
      // After stripping: "abc" — but tokens split on whitespace, so single token "a-b-c" -> "abc" (alphanumeric only).
      // The example tests the lowercase + strip + length-filter behavior.
      expect(r.tokens.every((t) => /^[a-z0-9]+$/.test(t))).toBe(true);
      expect(r.tokens.every((t) => t.length >= 2)).toBe(true);
    });
  });

  // ──────────────────────────────────────────────
  // search — orchestration
  // ──────────────────────────────────────────────
  describe('search (orchestration)', () => {
    it('returns cached result without calling repos on cache hit', async () => {
      const cached = {
        books: { items: [], total: 0, hasNextPage: false },
        authors: { items: [], total: 0, hasNextPage: false },
        meta: { warnings: [] },
      };
      cacheMock.get.mockResolvedValue(cached);

      const result = await service.search({ query: 'tolstoy' });

      expect(result.books).toBe(cached.books);
      expect(result.authors).toBe(cached.authors);
      expect(result.meta).toEqual({ warnings: [] });
      expect(bookRepoMock.search).not.toHaveBeenCalled();
      expect(authorRepoMock.search).not.toHaveBeenCalled();
    });

    it('calls cache.set after DB query on cache miss', async () => {
      await service.search({ query: 'tolstoy' });
      expect(cacheMock.set).toHaveBeenCalledTimes(1);
    });

    it('delegates to bookRepo.search and authorRepo.search in parallel', async () => {
      await service.search({ query: 'tolstoy' });
      expect(bookRepoMock.search).toHaveBeenCalledTimes(1);
      expect(authorRepoMock.search).toHaveBeenCalledTimes(1);
    });

    it('calculates hasNextPage=true when total > page * pageSize', async () => {
      // total=25, page=1, pageSize=20 → 25 > 20 → true
      const result = await service.search({ query: 'tolstoy' });
      expect(result.books.total).toBe(25);
      expect(result.books.hasNextPage).toBe(true);
    });

    it('calculates hasNextPage=false when total <= page * pageSize', async () => {
      // authors: total=15, page=1, pageSize=20 → 15 > 20 → false
      const result = await service.search({ query: 'tolstoy' });
      expect(result.authors.total).toBe(15);
      expect(result.authors.hasNextPage).toBe(false);
    });

    it('returns empty books and authors when no query and no filters', async () => {
      bookRepoMock.search.mockResolvedValue({ items: [], total: 0 });
      authorRepoMock.search.mockResolvedValue({ items: [], total: 0 });

      const result = await service.search({});
      expect(result.books.items).toHaveLength(0);
      expect(result.books.total).toBe(0);
      expect(result.authors.items).toHaveLength(0);
    });

    it('passes normalized args to repos', async () => {
      await service.search({ query: '  TOLSTOY  ' });
      expect(bookRepoMock.search).toHaveBeenCalledWith(
        expect.objectContaining({ query: 'tolstoy' }),
      );
    });

    it('attaches empty meta.warnings for a valid query', async () => {
      const result = await service.search({ query: 'tolstoy' });
      expect(result.meta).toEqual({ warnings: [] });
    });

    it('attaches QUERY_TOO_SHORT warning on the empty-result short-circuit', async () => {
      const result = await service.search({ query: 'ab' });
      expect(result.meta.warnings).toContain(SearchWarningCode.QUERY_TOO_SHORT);
      expect(result.books.total).toBe(0);
      expect(result.authors.total).toBe(0);
      expect(bookRepoMock.search).not.toHaveBeenCalled();
      expect(authorRepoMock.search).not.toHaveBeenCalled();
    });

    it('attaches QUERY_TOO_SHORT warning even when filters force a DB search', async () => {
      const result = await service.search({
        query: 'ab',
        filters: { genre: 'fiction' },
      });
      expect(result.meta.warnings).toContain(SearchWarningCode.QUERY_TOO_SHORT);
      // Filters were present → repos should still be hit
      expect(bookRepoMock.search).toHaveBeenCalledTimes(1);
      expect(authorRepoMock.search).toHaveBeenCalledTimes(1);
    });

    it('overrides cached meta.warnings with freshly computed warnings on cache hit', async () => {
      // Cached payload simulates an old entry with no warnings; the current
      // request has a short query that should still surface QUERY_TOO_SHORT.
      cacheMock.get.mockResolvedValue({
        books: { items: [], total: 0, hasNextPage: false },
        authors: { items: [], total: 0, hasNextPage: false },
        meta: { warnings: [] },
      });

      const result = await service.search({
        query: 'ab',
        filters: { genre: 'fiction' },
      });
      expect(result.meta.warnings).toContain(SearchWarningCode.QUERY_TOO_SHORT);
    });
  });
});
