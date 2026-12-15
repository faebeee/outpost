import { Module } from '@nestjs/common';
import { LocationController } from './api/location.controller';
import { LocationService } from './application/location.service';

/** Domain "location": where this outpost is; other domains register as sources (LocationService.register). */
@Module({
  controllers: [LocationController],
  providers: [LocationService],
  exports: [LocationService],
})
export class LocationModule {}
