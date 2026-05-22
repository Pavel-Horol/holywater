import { Field, InputType, Int } from '@nestjs/graphql';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

@InputType()
export class SearchFiltersInput {
  @Field(() => String, { nullable: true })
  @IsString()
  @MaxLength(100)
  @IsOptional()
  genre?: string;

  @Field(() => Int, { nullable: true })
  @IsInt()
  @Min(1000)
  @Max(2100)
  @IsOptional()
  publicationYearFrom?: number;

  @Field(() => Int, { nullable: true })
  @IsInt()
  @Min(1000)
  @Max(2100)
  @IsOptional()
  publicationYearTo?: number;
}
