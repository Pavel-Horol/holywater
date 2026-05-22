import { Field, ObjectType } from '@nestjs/graphql';

import { SearchWarningCode } from './search-warning-code.enum';

@ObjectType()
export class SearchMeta {
  @Field(() => [SearchWarningCode], {
    description:
      'Non-fatal conditions about the request (e.g. the query was too short to execute and was treated as empty).',
  })
  warnings: SearchWarningCode[];
}
