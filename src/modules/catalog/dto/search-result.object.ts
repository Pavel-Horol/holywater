import { Field, ObjectType } from '@nestjs/graphql';
import { AuthorPage } from './author-page.object';
import { BookPage } from './book-page.object';
import { SearchMeta } from './search-meta.object';

@ObjectType()
export class SearchResult {
  @Field(() => BookPage)
  books: BookPage;

  @Field(() => AuthorPage)
  authors: AuthorPage;

  @Field(() => SearchMeta)
  meta: SearchMeta;
}
