import DataLoader = require('dataloader');
import { In, Repository } from 'typeorm';

import { Genre } from '../entities/genre.entity';

export function createGenreByBookLoader(
  repo: Repository<Genre>,
): DataLoader<string, Genre> {
  return new DataLoader<string, Genre>(async (ids: readonly string[]) => {
    const genres = await repo.findBy({ id: In([...ids]) });
    const map = new Map(genres.map((g) => [g.id, g]));
    return ids.map((id) => map.get(id) ?? new Error(`Genre ${id} not found`));
  });
}
