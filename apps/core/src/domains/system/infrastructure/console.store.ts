import { Injectable, OnModuleInit } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { HOST_ROOT } from '../../../platform/host/host';
import { JsonFile } from '../../../platform/storage/json-file';

/**
 * CORE_DATA_DIR/console.json: whether the Pi's screen shows Outpost's note
 * before the login. Root's outpost-firstboot --report reads it (a systemd
 * path unit runs it when the file changes, outpost-console.path); it only
 * ever reads "preLogin": false from it. This device's own: not in backups.
 */
@Injectable()
export class ConsoleStore implements OnModuleInit {
  private readonly file = JsonFile.inDataDir<{ preLogin?: boolean }>('console.json', () => ({}), { mode: 0o644 });
  private preLogin = true;

  async onModuleInit(): Promise<void> {
    this.preLogin = (await this.file.load()).preLogin !== false;
  }

  /** the Outpost OS image (image/): its first start wrote /etc/outpost-image */
  image(): boolean {
    return existsSync(join(HOST_ROOT, 'etc/outpost-image'));
  }

  get(): boolean {
    return this.preLogin;
  }

  async set(preLogin: boolean): Promise<void> {
    this.preLogin = preLogin;
    await this.file.save({ preLogin });
  }
}
