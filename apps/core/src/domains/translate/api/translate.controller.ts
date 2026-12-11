import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { ActivityStore } from '../../../platform/activity/activity.store';
import { CurrentUser } from '../../../platform/auth/current-user.decorator';
import type { SessionUser } from '../../../platform/auth/auth.service';
import { assertControl, assertCsrf } from '../../../platform/http/control-guard';
import { TranslateService } from '../application/translate.service';
import { TranslateLanguages, TranslateRequest, TranslateResult } from '../domain/translate.dto';
import { LanguageCodePipe } from './language-code.pipe';

/**
 * Domain "translate": text translation on the Pi, without internet
 * (Bergamot). Every account translates; admins download and delete the
 * languages. 404 while the module isn't installed.
 */
@ApiTags('translate')
@Controller('api/translate')
export class TranslateController {
  constructor(
    private readonly translator: TranslateService,
    private readonly activity: ActivityStore,
  ) {}

  /** The languages: installed, being downloaded, offered by the catalog. */
  @Get('languages')
  languages(): Promise<TranslateLanguages> {
    this.translator.assertInstalled();
    return this.translator.languages();
  }

  /** Download a language (both directions to and from English) in the background. Admins only. */
  @Post('languages/:code')
  @HttpCode(202)
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  async install(
    @Param('code', LanguageCodePipe) code: string,
    @Headers('x-pi-monitor') piMonitor: string | undefined,
    @CurrentUser() user: SessionUser | undefined,
    @Req() req: Request,
  ): Promise<TranslateLanguages> {
    assertControl(piMonitor, user);
    this.translator.assertInstalled();
    const r = await this.translator.install(code);
    this.activity.record(req, 'translate.install', code);
    return r;
  }

  /** Stop a language's download, or delete its models. Admins only. */
  @Delete('languages/:code')
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  async remove(
    @Param('code', LanguageCodePipe) code: string,
    @Headers('x-pi-monitor') piMonitor: string | undefined,
    @CurrentUser() user: SessionUser | undefined,
    @Req() req: Request,
  ): Promise<TranslateLanguages> {
    assertControl(piMonitor, user);
    this.translator.assertInstalled();
    const r = await this.translator.remove(code);
    this.activity.record(req, 'translate.remove', code);
    return r;
  }

  /** Read the catalog of languages again now (needs internet). Admins only. */
  @Post('catalog')
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  async refreshCatalog(@Headers('x-pi-monitor') piMonitor: string | undefined, @CurrentUser() user: SessionUser | undefined): Promise<TranslateLanguages> {
    assertControl(piMonitor, user);
    this.translator.assertInstalled();
    await this.translator.refreshCatalog();
    return this.translator.languages();
  }

  /** Translate a text (up to 5000 characters), through English when there is no direct model. */
  @Post()
  @HttpCode(200)
  @ApiHeader({ name: 'X-Pi-Monitor', required: true, description: 'must be "1" (CSRF guard)' })
  translate(@Body() body: TranslateRequest, @Headers('x-pi-monitor') piMonitor: string | undefined): Promise<TranslateResult> {
    assertCsrf(piMonitor);
    this.translator.assertInstalled();
    return this.translator.translate(body);
  }
}
