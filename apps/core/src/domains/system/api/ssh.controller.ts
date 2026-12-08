import { Body, ConflictException, Controller, Get, Headers, Put, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ActivityStore } from '../../../platform/activity/activity.store';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { CurrentUser } from '../../../platform/auth/current-user.decorator';
import { assertControl } from '../../../platform/http/control-guard';
import { AdminOnly } from '../../../platform/http/security.guard';
import { SshRequest, SshState } from '../domain/ssh.dto';
import { SshStore } from '../infrastructure/ssh.store';

/**
 * SSH on this machine (System screen, the TUI's Admin > System): whether
 * people with an account on it can log in from another computer. Root's
 * host helper (host/ssh) switches it; core only asks. Admins only.
 */
@ApiTags('system')
@AdminOnly()
@Controller('api/system/ssh')
export class SshController {
  constructor(
    private readonly store: SshStore,
    private readonly activity: ActivityStore,
  ) {}

  /** Whether SSH runs, whether it can be switched here, and a switch still waiting. */
  @Get()
  state(): SshState {
    return this.store.state();
  }

  /** Switches SSH on or off (the helper applies it within seconds; poll the state). */
  @Put()
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  set(
    @Body() body: SshRequest,
    @Headers('x-pi-monitor') piMonitor: string | undefined,
    @CurrentUser() user: SessionUser | undefined,
    @Req() req: Request,
  ): SshState {
    assertControl(piMonitor, user);
    const now = this.store.state();
    if (!now.available) throw new ConflictException('The SSH switch is not set up: run ./manage.sh ssh setup on the Pi.');
    if (body.on && !now.server) throw new ConflictException('The OpenSSH server is not installed: run ./manage.sh ssh on on the Pi (it needs internet once).');
    this.store.ask(body.on);
    this.activity.record(req, 'system.ssh', body.on ? 'on' : 'off');
    return this.store.state();
  }
}
