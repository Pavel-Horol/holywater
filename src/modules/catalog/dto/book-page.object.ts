import { ObjectType } from '@nestjs/graphql';
import { Paginated } from '../../../common/shared/paginated';
import { Book } from '../entities/book.entity';

@ObjectType()
export class BookPage extends Paginated(Book) {}
