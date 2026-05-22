import { registerEnumType } from '@nestjs/graphql';

export enum SearchWarningCode {
  QUERY_TOO_SHORT = 'QUERY_TOO_SHORT',
}

registerEnumType(SearchWarningCode, {
  name: 'SearchWarningCode',
  description: 'Non-fatal conditions surfaced from a search request.',
});
