import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestled/config';

import { SearchCacheService } from '../cache/search-cache.service';
import { SearchInput } from './dto/search-args.input';
import { SearchResult } from './dto/search-result.object';
import { SearchWarningCode } from './dto/search-warning-code.enum';
import { AuthorRepository } from './repositories/author.repository';
import { BookRepository } from './repositories/book.repository';
import { NormalizedSearchArgs } from './types/normalized-search-args.type';

function emptyResult(warnings: SearchWarningCode[]): SearchResult {
  return {
    books: { items: [], total: 0, hasNextPage: false },
    authors: { items: [], total: 0, hasNextPage: false },
    meta: { warnings },
  };
}

@Injectable()
export class SearchService {
  constructor(
    private readonly bookRepo: BookRepository,
    private readonly authorRepo: AuthorRepository,
    private readonly searchCache: SearchCacheService,
    private readonly config: ConfigService,
  ) {}

  async search(args: SearchInput): Promise<SearchResult> {
    const normalized = this.normalize(args);

    if (!normalized.hasQuery && !normalized.hasFilters) {
      return emptyResult(normalized.warnings);
    }

    const cached = await this.searchCache.get(normalized);
    if (cached) {
      return { ...cached, meta: { warnings: normalized.warnings } };
    }

    const [books, authors] = await Promise.all([
      this.bookRepo.search(normalized),
      this.authorRepo.search(normalized),
    ]);

    const result: SearchResult = {
      books: {
        items: books.items,
        total: books.total,
        hasNextPage:
          books.total >
          normalized.booksPagination.page * normalized.booksPagination.pageSize,
      },
      authors: {
        items: authors.items,
        total: authors.total,
        hasNextPage:
          authors.total >
          normalized.authorsPagination.page *
            normalized.authorsPagination.pageSize,
      },
      meta: { warnings: normalized.warnings },
    };

    await this.searchCache.set(normalized, result);
    return result;
  }

  private normalize(args: SearchInput): NormalizedSearchArgs {
    const minQueryLength = this.config.get<number>(
      'SEARCH_MIN_QUERY_LENGTH',
      3,
    );
    const maxQueryLength = this.config.get<number>(
      'SEARCH_MAX_QUERY_LENGTH',
      200,
    );

    const rawQuery = (args.query ?? '').trim();
    if (rawQuery.length > maxQueryLength) {
      throw new BadRequestException(
        `query must be at most ${maxQueryLength} characters`,
      );
    }
    const query = rawQuery.toLowerCase();
    const tokens = query.split(/\s+/).filter(Boolean);
    const queryMeetsMinLength = query.length >= minQueryLength;

    const safeTokens = queryMeetsMinLength
      ? tokens
          .map((t) => t.replace(/[^a-z0-9]/g, ''))
          .filter((t) => t.length >= 2)
      : [];
    const prefixQuery =
      safeTokens.length > 0
        ? safeTokens.map((t) => `${t}:*`).join(' & ')
        : null;

    const filters = {
      genre: args.filters?.genre?.trim().toLowerCase() || undefined,
      publicationYearFrom: args.filters?.publicationYearFrom ?? undefined,
      publicationYearTo: args.filters?.publicationYearTo ?? undefined,
    };

    if (
      filters.publicationYearFrom != null &&
      filters.publicationYearTo != null &&
      filters.publicationYearFrom > filters.publicationYearTo
    ) {
      throw new BadRequestException(
        'publicationYearFrom must be <= publicationYearTo',
      );
    }

    const hasFilters = Boolean(
      filters.genre ||
        filters.publicationYearFrom != null ||
        filters.publicationYearTo != null,
    );

    const clampPage = (p?: number) => Math.max(1, p ?? 1);
    const clampSize = (s?: number) => Math.min(100, Math.max(1, s ?? 20));

    const warnings: SearchWarningCode[] = [];
    if (rawQuery.length > 0 && !queryMeetsMinLength) {
      warnings.push(SearchWarningCode.QUERY_TOO_SHORT);
    }

    return {
      query,
      hasQuery: tokens.length > 0 && queryMeetsMinLength,
      prefixQuery,
      tokens: safeTokens,
      filters,
      hasFilters,
      booksPagination: {
        page: clampPage(args.booksPagination?.page),
        pageSize: clampSize(args.booksPagination?.pageSize),
      },
      authorsPagination: {
        page: clampPage(args.authorsPagination?.page),
        pageSize: clampSize(args.authorsPagination?.pageSize),
      },
      warnings,
    };
  }
}
