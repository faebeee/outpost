import { Body, Controller, Get, Headers, Put, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ActivityStore } from '../../../platform/activity/activity.store';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { CurrentUser } from '../../../platform/auth/current-user.decorator';
import { assertControl } from '../../../platform/http/control-guard';
import { AdminOnly } from '../../../platform/http/security.guard';
import { ConsoleRequest, ConsoleSettings } from '../domain/console.dto';
import { ConsoleStore } from '../infrastructure/console.store';

/**
 * The Pi's own screen (System screen, Outpost OS image): whether the note
 * before the console login shows the addresses, the setup code, the
 * hotspot's password and its QR code. Admins only.
 */
@ApiTags('system')
@AdminOnly()
@Controller('api/system/console')
export class ConsoleController {
  constructor(
    private readonly store: ConsoleStore,
    private readonly activity: ActivityStore,
  ) {}

  /** Whether the note before the login is shown, and whether this is the Outpost OS image. */
  @Get()
  settings(): ConsoleSettings {
    return { image: this.store.image(), preLogin: this.store.get() };
  }

  /** Shows or hides the note before the login (the Pi's screen updates within seconds). */
  @Put()
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  async set(
    @Body() body: ConsoleRequest,
    @Headers('x-pi-monitor') piMonitor: string | undefined,
    @CurrentUser() user: SessionUser | undefined,
    @Req() req: Request,
  ): Promise<ConsoleSettings> {
    assertControl(piMonitor, user);
    const before = this.store.get();
    await this.store.set(body.preLogin);
    if (before !== body.preLogin) this.activity.record(req, 'system.console', body.preLogin ? 'on' : 'off');
    return this.settings();
  }
}
