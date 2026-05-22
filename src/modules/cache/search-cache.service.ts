import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestled/config';
import { createHash } from 'crypto';
import stableStringify = require('fast-json-stable-stringify');

import { RedisService } from '../redis/redis.service';
import { NormalizedSearchArgs } from '../catalog/types/normalized-search-args.type';
import { SearchResult } from '../catalog/dto/search-result.object';

const KEY_PREFIX = 'search:v2:';
const HASH_LENGTH = 16;

@Injectable()
export class SearchCacheService {
  private readonly logger = new Logger(SearchCacheService.name);
  private readonly ttl: number;

  constructor(
    private readonly config: ConfigService,
    private readonly redisService: RedisService,
  ) {
    this.ttl = this.config.get<number>('SEARCH_CACHE_TTL_SECONDS', 60);
  }

  buildKey(args: NormalizedSearchArgs): string | null {
    if (!args.hasQuery && !args.hasFilters) {
      return null;
    }

    const payload = {
      authorsPagination: args.authorsPagination,
      booksPagination: args.booksPagination,
      filters: {
        genre: args.filters.genre ?? null,
        publicationYearFrom: args.filters.publicationYearFrom ?? null,
        publicationYearTo: args.filters.publicationYearTo ?? null,
      },
      query: args.query,
    };

    const hash = createHash('sha256')
      .update(stableStringify(payload))
      .digest('hex')
      .slice(0, HASH_LENGTH);

    return `${KEY_PREFIX}${hash}`;
  }

  async get(args: NormalizedSearchArgs): Promise<SearchResult | null> {
    const key = this.buildKey(args);
    if (!key) return null;

    try {
      const raw = await this.redisService.get(key);
      if (!raw) return null;
      return JSON.parse(raw) as SearchResult;
    } catch (err) {
      this.logger.error('Cache get failed', (err as Error).message);
      return null;
    }
  }

  async set(args: NormalizedSearchArgs, result: SearchResult): Promise<void> {
    const key = this.buildKey(args);
    if (!key) return;

    try {
      await this.redisService.set(key, JSON.stringify(result), this.ttl);
    } catch (err) {
      this.logger.error('Cache set failed', (err as Error).message);
    }
  }
}
