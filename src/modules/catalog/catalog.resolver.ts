import { Args, Query, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';

import { JwtAuthGuard } from '../auth/guards/jwtAuth.guard';
import { GqlUserThrottlerGuard } from '../throttler/gql-user-throttler.guard';
import { SearchInput } from './dto/search-args.input';
import { SearchResult } from './dto/search-result.object';
import { SearchService } from './search.service';

@Resolver()
export class CatalogResolver {
  constructor(private readonly searchService: SearchService) {}

  @UseGuards(JwtAuthGuard, GqlUserThrottlerGuard)
  @Query(() => SearchResult, {
    name: 'search',
    description:
      'Search books and authors with optional filters and pagination',
  })
  async search(
    @Args('input', { nullable: true, defaultValue: {} }) input: SearchInput,
  ): Promise<SearchResult> {
    return this.searchService.search(input);
  }
}
