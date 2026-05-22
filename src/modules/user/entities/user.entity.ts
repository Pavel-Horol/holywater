import { ObjectType, Field } from '@nestjs/graphql';
import { BaseSchema } from '../../baseModule/baseSchema.entity';
import { Column, Entity, Index } from 'typeorm';
import { Role } from '../../../common/enums/userRole.enum';

@ObjectType()
@Entity('user')
export class User extends BaseSchema {
  @Column({ type: 'varchar', nullable: false })
  @Field(() => String)
  firstName: string;

  @Column({ type: 'varchar', nullable: false })
  @Field(() => String)
  lastName: string;

  @Index()
  @Column({ type: 'varchar', nullable: false, unique: true })
  @Field(() => String)
  email: string;

  @Column({ type: 'varchar', nullable: false, select: false })
  password: string;

  @Column({ type: 'boolean', default: false })
  @Field(() => Boolean)
  status: boolean;

  @Column({ type: 'varchar', nullable: true, select: false })
  token: string;

  @Column({ type: 'enum', enum: Role, default: Role.WRITER })
  @Field(() => Role)
  role: Role;
}
