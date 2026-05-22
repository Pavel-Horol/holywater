import { Parent, ResolveField, Resolver } from '@nestjs/graphql';

import { Author } from './entities/author.entity';
import { Book } from './entities/book.entity';
import { Genre } from './entities/genre.entity';
import { LoadersService } from './loaders/loaders.service';

@Resolver(() => Book)
export class BookFieldResolver {
  constructor(private readonly loaders: LoadersService) {}

  @ResolveField(() => Author)
  author(@Parent() book: Book): Promise<Author> {
    return this.loaders.authorById.load(book.authorId);
  }

  @ResolveField(() => Genre)
  genre(@Parent() book: Book): Promise<Genre> {
    return this.loaders.genreByBook.load(book.genreId);
  }
}
