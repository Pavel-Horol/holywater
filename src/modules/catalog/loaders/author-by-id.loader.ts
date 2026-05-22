import DataLoader = require('dataloader');
import { In, Repository } from 'typeorm';

import { Author } from '../entities/author.entity';

export function createAuthorByIdLoader(
  repo: Repository<Author>,
): DataLoader<string, Author> {
  return new DataLoader<string, Author>(async (ids: readonly string[]) => {
    const authors = await repo.findBy({ id: In([...ids]) });
    const map = new Map(authors.map((a) => [a.id, a]));
    return ids.map((id) => map.get(id) ?? new Error(`Author ${id} not found`));
  });
}
