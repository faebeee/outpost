import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { LocationService } from '../application/location.service';
import { OutpostLocation } from '../domain/location.dto';

/** Domain "location": where this outpost is (from a GPS on the host, such as Mesh's radio). */
@ApiTags('location')
@Controller('api/location')
export class LocationController {
  constructor(private readonly location: LocationService) {}

  /** The outpost's position, the newest any source knows; null when none knows one. */
  @Get()
  current(): OutpostLocation {
    return { position: this.location.current() };
  }
}
