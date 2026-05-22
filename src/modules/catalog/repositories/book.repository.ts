import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { CrudRepository } from '../../baseModule/base.repository';
import { Book } from '../entities/book.entity';
import { NormalizedSearchArgs } from '../types/normalized-search-args.type';

function escapeIlike(s: string): string {
  return s.replace(/[\\%_]/g, '\\$&');
}

@Injectable()
export class BookRepository extends CrudRepository<Book> {
  constructor(@InjectRepository(Book) repository: Repository<Book>) {
    super(repository);
  }

  async search(
    args: NormalizedSearchArgs,
  ): Promise<{ items: Book[]; total: number }> {
    if (!args.hasQuery && !args.hasFilters) {
      return { items: [], total: 0 };
    }

    const qb = this.repository.createQueryBuilder('book');

    if (args.filters.genre) qb.leftJoin('book.genre', 'genre');

    if (args.hasQuery) {
      const bookFts = `to_tsvector('english', coalesce(book.title, '') || ' ' || coalesce(book.description, ''))`;
      const authorExists = (predicate: string): string =>
        `EXISTS (SELECT 1 FROM authors a WHERE a.id = book."authorId" AND (${predicate}))`;
      const authorFts = (tsqExpr: string): string =>
        `to_tsvector('english', coalesce(a.name, '') || ' ' || coalesce(a.bio, '')) @@ ${tsqExpr}`;

      const wsq = `websearch_to_tsquery('english', :q)`;
      const parts: string[] = [
        `${bookFts} @@ ${wsq}`,
        authorExists(authorFts(wsq)),
      ];
      const params: Record<string, string> = { q: args.query };

      if (args.prefixQuery) {
        const pq = `to_tsquery('english', :prefixQ)`;
        parts.push(`${bookFts} @@ ${pq}`, authorExists(authorFts(pq)));
        params.prefixQ = args.prefixQuery;
      }

      // pg_trgm-backed ILIKE per token catches mid-word substrings
      // (e.g. "lyich" inside "Ilyich") that FTS+prefix cannot reach.
      if (args.tokens.length > 0) {
        const tokenAndClauses = args.tokens.map((token, i) => {
          const key = `ilike${i}`;
          params[key] = `%${escapeIlike(token)}%`;
          const bookCol = `(book.title ILIKE :${key} OR book.description ILIKE :${key})`;
          const authorCol = authorExists(
            `a.name ILIKE :${key} OR a.bio ILIKE :${key}`,
          );
          return `(${bookCol} OR ${authorCol})`;
        });
        parts.push(`(${tokenAndClauses.join(' AND ')})`);
      }

      qb.andWhere(`(${parts.join(' OR ')})`, params);
    }

    if (args.filters.genre) {
      qb.andWhere('LOWER(genre.name) = :genre', { genre: args.filters.genre });
    }
    if (args.filters.publicationYearFrom != null) {
      qb.andWhere('book.publicationYear >= :yFrom', {
        yFrom: args.filters.publicationYearFrom,
      });
    }
    if (args.filters.publicationYearTo != null) {
      qb.andWhere('book.publicationYear <= :yTo', {
        yTo: args.filters.publicationYearTo,
      });
    }

    if (args.hasQuery) {
      qb.addSelect(
        `ts_rank(
          to_tsvector('english', coalesce(book.title, '') || ' ' || coalesce(book.description, '')),
          websearch_to_tsquery('english', :q)
        )`,
        'rank',
      )
        .orderBy('rank', 'DESC')
        .addOrderBy('book.createdAt', 'DESC');
    } else {
      qb.orderBy('book.createdAt', 'DESC');
    }

    const [items, total] = await qb
      .skip((args.booksPagination.page - 1) * args.booksPagination.pageSize)
      .take(args.booksPagination.pageSize)
      .getManyAndCount();

    return { items, total };
  }
}
