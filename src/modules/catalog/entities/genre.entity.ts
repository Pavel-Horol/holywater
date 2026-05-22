import { Field, ObjectType } from '@nestjs/graphql';
import { Column, Entity, OneToMany } from 'typeorm';
import { BaseSchema } from '../../baseModule/baseSchema.entity';
import { Book } from './book.entity';

@ObjectType()
@Entity('genres')
export class Genre extends BaseSchema {
  @Column({ type: 'varchar', nullable: false, unique: true })
  @Field(() => String)
  name: string;

  @OneToMany(() => Book, (book) => book.genre)
  // @Field(() => [Book], { nullable: true })
  books: Book[];
}
