import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTrgmIndexes1779500000000 implements MigrationInterface {
  name = 'AddTrgmIndexes1779500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

    await queryRunner.query(`
      CREATE INDEX "idx_book_title_trgm"       ON "books"
      USING GIN ("title"       gin_trgm_ops)
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_book_description_trgm" ON "books"
      USING GIN ("description" gin_trgm_ops)
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_author_name_trgm"      ON "authors"
      USING GIN ("name"        gin_trgm_ops)
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_author_bio_trgm"       ON "authors"
      USING GIN ("bio"         gin_trgm_ops)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_author_bio_trgm"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_author_name_trgm"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_book_description_trgm"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_book_title_trgm"`);
    // pg_trgm extension is left in place — other code/migrations may depend on it.
  }
}
