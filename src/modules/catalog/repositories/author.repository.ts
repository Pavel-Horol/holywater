import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { CrudRepository } from '../../baseModule/base.repository';
import { Author } from '../entities/author.entity';
import { Book } from '../entities/book.entity';
import { Genre } from '../entities/genre.entity';
import { NormalizedSearchArgs } from '../types/normalized-search-args.type';

function escapeIlike(s: string): string {
  return s.replace(/[\\%_]/g, '\\$&');
}

@Injectable()
export class AuthorRepository extends CrudRepository<Author> {
  constructor(@InjectRepository(Author) repository: Repository<Author>) {
    super(repository);
  }

  async search(
    args: NormalizedSearchArgs,
  ): Promise<{ items: Author[]; total: number }> {
    if (!args.hasQuery && !args.hasFilters) {
      return { items: [], total: 0 };
    }

    const qb = this.repository.createQueryBuilder('author');

    if (args.hasQuery) {
      const authorFts = `to_tsvector('english', coalesce(author.name, '') || ' ' || coalesce(author.bio, ''))`;
      const parts: string[] = [
        `${authorFts} @@ websearch_to_tsquery('english', :q)`,
      ];
      const params: Record<string, string> = { q: args.query };

      if (args.prefixQuery) {
        parts.push(`${authorFts} @@ to_tsquery('english', :prefixQ)`);
        params.prefixQ = args.prefixQuery;
      }

      // pg_trgm-backed ILIKE per token for mid-word substring matches.
      if (args.tokens.length > 0) {
        const tokenAndClauses = args.tokens.map((token, i) => {
          const key = `ilike${i}`;
          params[key] = `%${escapeIlike(token)}%`;
          return `(author.name ILIKE :${key} OR author.bio ILIKE :${key})`;
        });
        parts.push(`(${tokenAndClauses.join(' AND ')})`);
      }

      qb.andWhere(`(${parts.join(' OR ')})`, params);
    }

    if (args.hasFilters) {
      const sub = this.repository.manager
        .createQueryBuilder()
        .subQuery()
        .select('1')
        .from(Book, 'b')
        .where('"b"."authorId" = "author"."id"');

      if (args.filters.genre) {
        sub
          .innerJoin(Genre, 'g', 'g.id = b.genreId')
          .andWhere('LOWER(g.name) = :genre');
      }
      if (args.filters.publicationYearFrom != null) {
        sub.andWhere('b.publicationYear >= :yFrom');
      }
      if (args.filters.publicationYearTo != null) {
        sub.andWhere('b.publicationYear <= :yTo');
      }

      const params: Record<string, unknown> = {};
      if (args.filters.genre) params.genre = args.filters.genre;
      if (args.filters.publicationYearFrom != null)
        params.yFrom = args.filters.publicationYearFrom;
      if (args.filters.publicationYearTo != null)
        params.yTo = args.filters.publicationYearTo;

      qb.andWhere(`EXISTS ${sub.getQuery()}`, params);
    }

    qb.orderBy('author.name', 'ASC');

    const [items, total] = await qb
      .skip((args.authorsPagination.page - 1) * args.authorsPagination.pageSize)
      .take(args.authorsPagination.pageSize)
      .getManyAndCount();

    return { items, total };
  }
}
