import { Global, Module } from '@nestjs/common';
import { ThrottlerModule, ThrottlerModuleOptions } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { ConfigService } from '@nestled/config';

import { RedisService } from '../redis/redis.service';
import { GqlUserThrottlerGuard } from './gql-user-throttler.guard';

@Global()
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, RedisService],
      useFactory: (
        config: ConfigService,
        redisService: RedisService,
      ): ThrottlerModuleOptions => ({
        throttlers: [
          {
            name: 'default',
            ttl: config.get<number>('THROTTLE_TTL_MS', 60000),
            limit: config.get<number>('THROTTLE_LIMIT', 30),
          },
        ],
        storage: new ThrottlerStorageRedisService(redisService.client),
      }),
    }),
  ],
  providers: [GqlUserThrottlerGuard],
  exports: [GqlUserThrottlerGuard],
})
export class AppThrottlerModule {}
