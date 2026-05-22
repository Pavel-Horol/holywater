import { SearchWarningCode } from '../dto/search-warning-code.enum';

export interface NormalizedSearchArgs {
  query: string;
  hasQuery: boolean;
  prefixQuery: string | null;
  tokens: string[];
  filters: {
    genre?: string;
    publicationYearFrom?: number;
    publicationYearTo?: number;
  };
  hasFilters: boolean;
  booksPagination: { page: number; pageSize: number };
  authorsPagination: { page: number; pageSize: number };
  warnings: SearchWarningCode[];
}
