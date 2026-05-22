import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCatalog1779321600000 implements MigrationInterface {
  name = 'CreateCatalog1779321600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "authors" (
        "id"        uuid      NOT NULL DEFAULT uuid_generate_v4(),
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        "deletedAt" TIMESTAMP,
        "name"      varchar   NOT NULL,
        "bio"       text,
        CONSTRAINT "PK_author" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "genres" (
        "id"        uuid      NOT NULL DEFAULT uuid_generate_v4(),
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        "deletedAt" TIMESTAMP,
        "name"      varchar   NOT NULL,
        CONSTRAINT "UQ_genre_name" UNIQUE ("name"),
        CONSTRAINT "PK_genre" PRIMARY KEY ("id")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "books" (
        "id"              uuid      NOT NULL DEFAULT uuid_generate_v4(),
        "createdAt"       TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt"       TIMESTAMP NOT NULL DEFAULT now(),
        "deletedAt"       TIMESTAMP,
        "title"           varchar   NOT NULL,
        "description"     text,
        "publicationYear" int       NOT NULL,
        "authorId"        uuid      NOT NULL,
        "genreId"         uuid      NOT NULL,
        CONSTRAINT "PK_book"        PRIMARY KEY ("id"),
        CONSTRAINT "FK_book_author" FOREIGN KEY ("authorId")
          REFERENCES "authors"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_book_genre"  FOREIGN KEY ("genreId")
          REFERENCES "genres"("id")  ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_book_title"    ON "books" ("title")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_book_authorId" ON "books" ("authorId")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_book_genreId"  ON "books" ("genreId")`,
    );
    await queryRunner.query(`
      CREATE INDEX "idx_book_fts" ON "books"
      USING GIN (to_tsvector('english',
        coalesce("title", '') || ' ' || coalesce("description", '')
      ))
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_author_fts" ON "authors"
      USING GIN (to_tsvector('english',
        coalesce("name", '') || ' ' || coalesce("bio", '')
      ))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_author_fts"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_book_fts"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_book_genreId"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_book_authorId"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_book_title"`);
    await queryRunner.query(`DROP TABLE "books"`);
    await queryRunner.query(`DROP TABLE "genres"`);
    await queryRunner.query(`DROP TABLE "authors"`);
  }
}
