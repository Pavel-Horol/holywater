import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CacheModule } from '../cache/cache.module';
import { AuthorFieldResolver } from './author.resolver';
import { BookFieldResolver } from './book.resolver';
import { CatalogResolver } from './catalog.resolver';
import { Author } from './entities/author.entity';
import { Book } from './entities/book.entity';
import { Genre } from './entities/genre.entity';
import { LoadersService } from './loaders/loaders.service';
import { AuthorRepository } from './repositories/author.repository';
import { BookRepository } from './repositories/book.repository';
import { SearchService } from './search.service';

@Module({
  imports: [TypeOrmModule.forFeature([Book, Author, Genre]), CacheModule],
  providers: [
    CatalogResolver,
    BookFieldResolver,
    AuthorFieldResolver,
    BookRepository,
    AuthorRepository,
    SearchService,
    LoadersService,
  ],
  exports: [SearchService],
})
export class CatalogModule {}
