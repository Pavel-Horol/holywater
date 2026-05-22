import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { faker } from '@faker-js/faker';
import { Repository } from 'typeorm';
import { AppModule } from '../../app.module';
import { Author } from '../../modules/catalog/entities/author.entity';
import { Book } from '../../modules/catalog/entities/book.entity';
import { Genre } from '../../modules/catalog/entities/genre.entity';

const AUTHOR_NAMES = [
  'Leo Tolstoy',
  'Fyodor Dostoevsky',
  'Anton Chekhov',
  'Stephen King',
  'Jane Austen',
];

const GENRE_NAMES = [
  'Fiction',
  'Non-Fiction',
  'Mystery',
  'Sci-Fi',
  'Romance',
  'Biography',
  'History',
];

const BOOKS_COUNT = 1000;
const BATCH_SIZE = 100;

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'error', 'warn'],
  });

  const authorRepo = app.get<Repository<Author>>(getRepositoryToken(Author));
  const genreRepo = app.get<Repository<Genre>>(getRepositoryToken(Genre));
  const bookRepo = app.get<Repository<Book>>(getRepositoryToken(Book));

  // reproducible seed
  faker.seed(42);

  // Idempotency — wipe before seed
  console.log('Clearing existing catalog data...');
  await bookRepo.createQueryBuilder().delete().execute();
  await authorRepo.createQueryBuilder().delete().execute();
  await genreRepo.createQueryBuilder().delete().execute();

  // Authors — small set, save() is fine and gives us back generated ids
  console.log('Seeding authors...');
  const authors = await authorRepo.save(
    AUTHOR_NAMES.map((name) => ({
      name,
      bio: faker.lorem.paragraph({ min: 3, max: 6 }),
    })),
  );
  console.log(`  -> ${authors.length} authors`);

  // Genres
  console.log('Seeding genres...');
  const genres = await genreRepo.save(GENRE_NAMES.map((name) => ({ name })));
  console.log(`  -> ${genres.length} genres`);

  // Books — bulk insert() runs one multi-row INSERT per batch (no per-row
  // SELECTs, no entity hooks). For seed data we don't need entity hydration
  // or generated maps back, so this is dramatically faster than save().
  console.log(`Seeding ${BOOKS_COUNT} books...`);
  for (let batch = 0; batch < BOOKS_COUNT / BATCH_SIZE; batch++) {
    const records = Array.from({ length: BATCH_SIZE }, () => ({
      title: faker.lorem.words({ min: 2, max: 5 }),
      description: faker.lorem.paragraphs({ min: 1, max: 3 }, '\n\n'),
      publicationYear: faker.number.int({ min: 1900, max: 2024 }),
      authorId: faker.helpers.arrayElement(authors).id,
      genreId: faker.helpers.arrayElement(genres).id,
    }));
    await bookRepo.insert(records);
    console.log(`  -> batch ${batch + 1}/${BOOKS_COUNT / BATCH_SIZE} done`);
  }

  console.log('Seed complete.');
  await app.close();
}

bootstrap().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
