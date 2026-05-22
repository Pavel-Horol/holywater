import { Injectable, Scope } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import DataLoader = require('dataloader');

import { Author } from '../entities/author.entity';
import { Book } from '../entities/book.entity';
import { Genre } from '../entities/genre.entity';
import { createAuthorByIdLoader } from './author-by-id.loader';
import { createBooksByAuthorLoader } from './books-by-author.loader';
import { createGenreByBookLoader } from './genre-by-book.loader';

@Injectable({ scope: Scope.REQUEST })
export class LoadersService {
  readonly authorById: DataLoader<string, Author>;
  readonly genreByBook: DataLoader<string, Genre>;
  readonly booksByAuthor: DataLoader<string, Book[]>;

  constructor(
    @InjectRepository(Author) authorRepo: Repository<Author>,
    @InjectRepository(Genre) genreRepo: Repository<Genre>,
    @InjectRepository(Book) bookRepo: Repository<Book>,
  ) {
    this.authorById = createAuthorByIdLoader(authorRepo);
    this.genreByBook = createGenreByBookLoader(genreRepo);
    this.booksByAuthor = createBooksByAuthorLoader(bookRepo);
  }
}
