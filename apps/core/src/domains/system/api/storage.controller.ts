import { Body, ConflictException, Controller, Get, Headers, HttpCode, Post, Put, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ActivityStore } from '../../../platform/activity/activity.store';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { CurrentUser } from '../../../platform/auth/current-user.decorator';
import { assertControl } from '../../../platform/http/control-guard';
import { AdminOnly } from '../../../platform/http/security.guard';
import { StorageChoice, StorageState } from '../domain/storage.dto';
import { StorageStore } from '../infrastructure/storage.store';

/**
 * Where maps, books and shared files are kept (the first run's storage
 * question, Backup > Storage): the data folder or a USB drive. Root's host
 * helper (host/storage) mounts the drive and moves the data, during which
 * Outpost restarts; core only asks. Admins only.
 */
@ApiTags('system')
@AdminOnly()
@Controller('api/system/storage')
export class StorageController {
  constructor(
    private readonly store: StorageStore,
    private readonly activity: ActivityStore,
  ) {}

  /** Where the data is, the USB drives plugged in, and the last move. */
  @Get()
  state(): StorageState {
    return this.store.state();
  }

  /** Looks for USB drives again (the helper reports within seconds; poll the state). */
  @Post('scan')
  @HttpCode(200)
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  scan(@Headers('x-pi-monitor') piMonitor: string | undefined, @CurrentUser() user: SessionUser | undefined): StorageState {
    assertControl(piMonitor, user);
    const now = this.available();
    if (now.run.state !== 'running' && now.requested === null) this.store.ask({ target: 'scan' });
    return this.store.state();
  }

  /**
   * Chooses where maps, books and shared files go. A drive is mounted (at
   * every boot too) and the data moved there; "data" keeps them in the data
   * folder, moving them back from a drive. A move restarts Outpost.
   */
  @Put()
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  choose(
    @Body() body: StorageChoice,
    @Headers('x-pi-monitor') piMonitor: string | undefined,
    @CurrentUser() user: SessionUser | undefined,
    @Req() req: Request,
  ): StorageState {
    assertControl(piMonitor, user);
    const now = this.available();
    if (now.run.state === 'running' || (now.requested !== null && now.requested !== 'scan')) {
      throw new ConflictException('The data is being moved: wait until it is done.');
    }
    if (body.target === 'data') {
      if (now.location === 'drive') this.store.ask({ target: 'data' });
      this.store.markChosen();
      this.activity.record(req, 'system.storage', 'the data folder');
      return this.store.state();
    }
    const drive = now.drives.find((d) => d.uuid === body.uuid);
    if (!drive) throw new ConflictException('That drive is not plugged in (any more): look again.');
    if (!drive.supported) throw new ConflictException(`Outpost can't use a ${drive.fsType ?? 'drive without a'} file system: format it as exFAT or ext4 first.`);
    if (!drive.inUse) this.store.ask({ target: 'drive', uuid: drive.uuid });
    this.store.markChosen();
    this.activity.record(req, 'system.storage', drive.label ?? drive.uuid);
    return this.store.state();
  }

  private available(): StorageState {
    const now = this.store.state();
    if (!now.available) throw new ConflictException('Choosing a drive is not set up: run ./manage.sh storage setup on the Pi.');
    return now;
  }
}
