import { Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { Author } from './entities/author.entity';
import { Book } from './entities/book.entity';
import { LoadersService } from './loaders/loaders.service';

@Resolver(() => Author)
export class AuthorFieldResolver {
  constructor(private readonly loaders: LoadersService) {}

  @ResolveField(() => [Book])
  books(@Parent() author: Author): Promise<Book[]> {
    return this.loaders.booksByAuthor.load(author.id);
  }
}
