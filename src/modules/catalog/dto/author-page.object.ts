import { ObjectType } from '@nestjs/graphql';
import { Paginated } from '../../../common/shared/paginated';
import { Author } from '../entities/author.entity';

@ObjectType()
export class AuthorPage extends Paginated(Author) {}
