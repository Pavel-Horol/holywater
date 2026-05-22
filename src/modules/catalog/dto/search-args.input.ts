import { Field, InputType } from '@nestjs/graphql';
import {
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PaginationInput } from '../../../common/shared/pagination.input';
import { SearchFiltersInput } from './search-filters.input';

@InputType()
export class SearchInput {
  @Field(() => String, { nullable: true })
  @IsString()
  // 500 is a hard ceiling to reject obviously malicious payloads at the
  // validation layer. The effective business limit is `SEARCH_MAX_QUERY_LENGTH`
  // (default 200), enforced in SearchService against config.
  @MaxLength(500)
  @IsOptional()
  query?: string;

  @Field(() => SearchFiltersInput, { nullable: true })
  @Type(() => SearchFiltersInput)
  @ValidateNested()
  @IsOptional()
  filters?: SearchFiltersInput;

  @Field(() => PaginationInput, { nullable: true })
  @Type(() => PaginationInput)
  @ValidateNested()
  @IsOptional()
  booksPagination?: PaginationInput;

  @Field(() => PaginationInput, { nullable: true })
  @Type(() => PaginationInput)
  @ValidateNested()
  @IsOptional()
  authorsPagination?: PaginationInput;
}
