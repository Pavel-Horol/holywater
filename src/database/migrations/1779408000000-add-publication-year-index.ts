import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPublicationYearIndex1779408000000
  implements MigrationInterface
{
  name = 'AddPublicationYearIndex1779408000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_book_publicationYear" ON "books" ("publicationYear")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_book_publicationYear"`);
  }
}
