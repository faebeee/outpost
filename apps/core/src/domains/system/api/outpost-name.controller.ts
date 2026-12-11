import { Body, Controller, Get, Headers, Put, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ActivityStore } from '../../../platform/activity/activity.store';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { CurrentUser } from '../../../platform/auth/current-user.decorator';
import { assertControl } from '../../../platform/http/control-guard';
import { AdminOnly } from '../../../platform/http/security.guard';
import { InstanceService } from '../../../platform/instance/instance.service';
import { OutpostName, RenameRequest } from '../domain/name.dto';

/**
 * This outpost's name (Config screen; Sync's PUT /api/sync/instance too). Every
 * account reads it in GET /api/auth/state; other outposts get it when
 * they sync or hear it on the network. Changing it is an admin's.
 */
@ApiTags('system')
@AdminOnly()
@Controller('api/system/name')
export class OutpostNameController {
  constructor(
    private readonly instance: InstanceService,
    private readonly activity: ActivityStore,
  ) {}

  /** The current name. */
  @Get()
  get(): OutpostName {
    return { name: this.instance.name };
  }

  /** Renames this outpost. */
  @Put()
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  async set(
    @Body() body: RenameRequest,
    @Headers('x-pi-monitor') pm: string | undefined,
    @CurrentUser() user: SessionUser | undefined,
    @Req() req: Request,
  ): Promise<OutpostName> {
    assertControl(pm, user);
    await this.instance.rename(body.name);
    this.activity.record(req, 'system.rename', this.instance.name);
    return { name: this.instance.name };
  }
}
