import { Module } from '@nestjs/common';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { GraphQLModule } from '@nestjs/graphql';

import { formatError } from './common/graphql/format-error';
import { AppConfigModule } from './config/appConfig.module';
import { DatabaseModule } from './database/database.module';
import { RedisModule } from './modules/redis/redis.module';
import { AppThrottlerModule } from './modules/throttler/throttler.module';
import { UserModule } from './modules/user/user.module';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      playground: true,
      autoSchemaFile: 'schema.gql',
      sortSchema: true,
      context: ({ req, res }) => ({ req, res }),
      formatError,
    }),
    AppConfigModule,
    RedisModule,
    AppThrottlerModule,
    AuthModule,
    DatabaseModule,
    UserModule,
    CatalogModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
