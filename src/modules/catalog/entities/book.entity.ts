import { Field, Int, ObjectType } from '@nestjs/graphql';
import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseSchema } from '../../baseModule/baseSchema.entity';
import { Author } from './author.entity';
import { Genre } from './genre.entity';

@ObjectType()
@Entity('books')
export class Book extends BaseSchema {
  @Column({ type: 'varchar', nullable: false })
  @Field(() => String)
  title: string;

  @Column({ type: 'text', nullable: true })
  @Field(() => String, { nullable: true })
  description: string | null;

  @Index()
  @Column({ type: 'int' })
  @Field(() => Int)
  publicationYear: number;

  @Column({ type: 'uuid' })
  authorId: string;

  @ManyToOne(() => Author, (author) => author.books, {
    onDelete: 'CASCADE',
    nullable: false,
  })
  @JoinColumn({ name: 'authorId' })
  @Field(() => Author)
  author: Author;

  @Column({ type: 'uuid' })
  genreId: string;

  @ManyToOne(() => Genre, (genre) => genre.books, {
    eager: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'genreId' })
  @Field(() => Genre)
  genre: Genre;
}
