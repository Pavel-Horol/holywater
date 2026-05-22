import { Field, ObjectType } from '@nestjs/graphql';
import { Column, Entity, OneToMany } from 'typeorm';
import { BaseSchema } from '../../baseModule/baseSchema.entity';
import { Book } from './book.entity';

@ObjectType()
@Entity('authors')
export class Author extends BaseSchema {
  @Column({ type: 'varchar', nullable: false })
  @Field(() => String)
  name: string;

  @Column({ type: 'text', nullable: true })
  @Field(() => String, { nullable: true })
  bio: string | null;

  @OneToMany(() => Book, (book) => book.author)
  @Field(() => [Book], {
    description:
      "Up to 10 most recent books by this author. For paginated access to an author's full catalog, use the top-level `search` query with filters.",
  })
  books: Book[];
}
