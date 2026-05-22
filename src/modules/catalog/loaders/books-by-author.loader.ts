import DataLoader = require('dataloader');
import { Repository } from 'typeorm';

import { Book } from '../entities/book.entity';

// Cap to prevent response-size amplification: an author can have an
// unbounded number of books, and Author.books is reachable from search.
const MAX_BOOKS_PER_AUTHOR = 10;

interface RankedBookRow {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  title: string;
  description: string | null;
  publicationYear: number;
  authorId: string;
  genreId: string;
}

export function createBooksByAuthorLoader(
  repo: Repository<Book>,
): DataLoader<string, Book[]> {
  return new DataLoader<string, Book[]>(
    async (authorIds: readonly string[]) => {
      if (authorIds.length === 0) return [];

      const rows: RankedBookRow[] = await repo.query(
        `
          SELECT id, "createdAt", "updatedAt", "deletedAt",
                 title, description, "publicationYear", "authorId", "genreId"
          FROM (
            SELECT b.*,
                   ROW_NUMBER() OVER (
                     PARTITION BY "authorId"
                     ORDER BY "createdAt" DESC
                   ) AS rn
            FROM books b
            WHERE b."authorId" = ANY($1::uuid[])
              AND b."deletedAt" IS NULL
          ) ranked
          WHERE rn <= $2
          ORDER BY "authorId", "createdAt" DESC
        `,
        [[...authorIds], MAX_BOOKS_PER_AUTHOR],
      );

      const map = new Map<string, Book[]>();
      for (const row of rows) {
        const book = repo.create(row);
        const list = map.get(book.authorId) ?? [];
        list.push(book);
        map.set(book.authorId, list);
      }
      return authorIds.map((id) => map.get(id) ?? []);
    },
  );
}
