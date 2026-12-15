import { Body, Controller, ForbiddenException, Get, Header, Headers, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ApiExcludeEndpoint, ApiHeader, ApiParam, ApiTags } from '@nestjs/swagger';
import { ActivityStore } from '../../../platform/activity/activity.store';
import { CurrentUser } from '../../../platform/auth/current-user.decorator';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { assertControl } from '../../../platform/http/control-guard';
import { AdminOnly } from '../../../platform/http/security.guard';
import { NetworkService } from '../application/network.service';
import { statusText } from '../application/network-cli';
import { NetworkInterfaceDetail, NetworkState, SetCountryRequest, SetInterfaceRequest } from '../domain/network.dto';

/**
 * Domain "network" (admins only: "admin": true in apps/network/module.json):
 * the Pi's interfaces, and for each Wi-Fi interface its job, joining a Wi-Fi
 * network or running a hotspot (one interface can run the hotspot while
 * another joins a Wi-Fi). Core only writes the request; root's Wi-Fi helper
 * (host/wifi) checks every value again, applies it a few seconds later and
 * undoes a change that fails or would leave the Pi without a connection.
 */
@ApiTags('network')
@Controller('api/network')
@AdminOnly()
export class NetworkController {
  constructor(
    private readonly network: NetworkService,
    private readonly activity: ActivityStore,
  ) {}

  /** Every interface (Wi-Fi first, then cables), the networks nearby, the country, a change being applied. */
  @Get('interfaces')
  interfaces(): NetworkState {
    return this.network.state();
  }

  /** One Wi-Fi interface for its page, with its hotspot's password. 404: not a Wi-Fi interface. */
  @Get('interfaces/:name')
  @ApiParam({ name: 'name', example: 'wlan0' })
  interface(@Param('name') name: string): NetworkInterfaceDetail {
    return this.network.detail(name);
  }

  /**
   * A Wi-Fi interface's job: join a network, run a hotspot, or off (left
   * alone). Kept at every boot. The helper applies it within a minute and
   * undoes it when it fails or would leave the Pi without any connection
   * (the error in `error`). 409 without the helper or while a change applies.
   */
  @Put('interfaces/:name')
  @HttpCode(200)
  @ApiParam({ name: 'name', example: 'wlan0' })
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  setInterface(
    @Param('name') name: string,
    @Body() body: SetInterfaceRequest,
    @Headers('x-pi-monitor') piMonitor: string | undefined,
    @CurrentUser() user: SessionUser | undefined,
    @Req() req: Request,
  ): NetworkState {
    assertControl(piMonitor, user);
    const state = this.network.setInterface(name, body);
    this.activity.record(req, `network.${body.job}`, body.job === 'off' ? name : `${name}: ${body.ssid ?? ''}`);
    return state;
  }

  /** Looks for Wi-Fi networks nearby again (with the interfaces that don't run a hotspot). */
  @Post('scan')
  @HttpCode(200)
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  scan(@Headers('x-pi-monitor') piMonitor: string | undefined, @CurrentUser() user: SessionUser | undefined): NetworkState {
    assertControl(piMonitor, user);
    return this.network.scan();
  }

  /** The Wi-Fi country: which channels and power the radios may use (required by law). */
  @Put('country')
  @HttpCode(200)
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  setCountry(
    @Body() body: SetCountryRequest,
    @Headers('x-pi-monitor') piMonitor: string | undefined,
    @CurrentUser() user: SessionUser | undefined,
    @Req() req: Request,
  ): NetworkState {
    assertControl(piMonitor, user);
    const state = this.network.setCountry(body.country);
    this.activity.record(req, 'network.country', body.country);
    return state;
  }

  /** ./manage.sh network status, as text. Local token only. */
  @Get('cli/status')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @ApiExcludeEndpoint()
  cliStatus(@CurrentUser() user: SessionUser | undefined): string {
    if (user?.local !== true) throw new ForbiddenException('Only the scripts on the Pi can do this (./manage.sh network).');
    return statusText(this.network.state());
  }
}
