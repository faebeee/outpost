import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DriveService } from '../application/drive.service';
import { DriveState } from '../domain/drive.dto';

/**
 * The storage drive's state for every account (ANY_ACCOUNT in
 * auth.middleware.ts): the web app blocks the screen while it is missing.
 * Choosing a drive is the admins' (StorageController).
 */
@ApiTags('system')
@Controller('api/system/drive')
export class DriveController {
  constructor(private readonly drive: DriveService) {}

  /** Whether the storage drive is missing (unplugged, not mounted). */
  @Get()
  state(): DriveState {
    return this.drive.state();
  }
}
