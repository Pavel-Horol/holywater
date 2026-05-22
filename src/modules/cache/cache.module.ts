import { Module } from '@nestjs/common';

import { RedisModule } from '../redis/redis.module';
import { SearchCacheService } from './search-cache.service';

@Module({
  imports: [RedisModule],
  providers: [SearchCacheService],
  exports: [SearchCacheService],
})
export class CacheModule {}
