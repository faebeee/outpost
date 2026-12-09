import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { basename, dirname } from 'node:path';
import { driveDir, driveMissingAtStart, driveMissingNow } from '../../../platform/storage/drive';
import { canRestartItself, requestRestart } from '../../../platform/runtime/restart';
import type { DriveState } from '../domain/drive.dto';

/** how often the drive is looked for (ms): a few stat calls */
const WATCH_MS = 5_000;

/**
 * The storage drive (platform/storage/drive.ts) while core runs: missing at
 * the start (its modules count as not installed) or unplugged since. Once
 * it is back, core restarts itself, so its modules start (again) on it;
 * where nothing would start core again (development, nohup), ./start.sh
 * has to.
 */
@Injectable()
export class DriveService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Drive');
  private timer?: NodeJS.Timeout;
  private missing = false;
  private wasMissing = false;
  private restarting = false;
  /** back, but core can't restart itself: ./start.sh */
  private needsStart = false;

  onModuleInit() {
    if (!driveDir()) return;
    this.missing = driveMissingAtStart();
    this.wasMissing = this.missing;
    if (this.missing) this.log.warn(`The storage drive (${driveDir()}) is not there: maps, books and files are off until it is plugged in.`);
    this.timer = setInterval(() => this.check(), WATCH_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private check() {
    const now = driveMissingNow();
    if (now && !this.missing) this.log.warn(`The storage drive (${driveDir()}) is gone.`);
    this.missing = now;
    if (now) {
      this.wasMissing = true;
      return;
    }
    if (this.wasMissing && !this.restarting) {
      this.wasMissing = false;
      this.log.log('The storage drive is back: restarting to use it.');
      this.restarting = requestRestart();
      if (!this.restarting) {
        this.needsStart = true;
        this.log.warn('Run ./start.sh to use the storage drive again.');
      }
    }
  }

  state(): DriveState {
    const dir = driveDir();
    return {
      chosen: !!dir,
      missing: this.missing,
      name: dir ? basename(dirname(dir)) || null : null,
      folder: dir,
      restartsByItself: canRestartItself(),
      restarting: this.restarting,
      needsStart: this.needsStart,
    };
  }
}
